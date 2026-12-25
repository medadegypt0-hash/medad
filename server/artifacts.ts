import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import JSZip from "jszip";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import {
  isContentChapterItem,
  isPackAssetItem,
  type Edition,
  type Product,
  type PublicSettings,
} from "../src/shared/types.ts";
import { shapeLineForPdf, type ShapedRun } from "./arabicShaper.ts";
import { assertSafeObjectKey, putArtifactObject } from "./storage.ts";

const FONTS_ROOT = path.resolve(process.cwd(), "assets", "fonts");

export const DOWNLOAD_SIGNING_SECRET_REQUIRED_MESSAGE =
  "DOWNLOAD_SIGNING_SECRET is required in production";

let devEphemeralSecret: string | null = null;

export function assertSigningSecret(isProduction = process.env.NODE_ENV === "production"): string {
  const configured = (process.env.DOWNLOAD_SIGNING_SECRET ?? "").trim();
  if (configured) return configured;
  if (isProduction) {
    console.error(DOWNLOAD_SIGNING_SECRET_REQUIRED_MESSAGE);
    throw new Error(DOWNLOAD_SIGNING_SECRET_REQUIRED_MESSAGE);
  }
  if (!devEphemeralSecret) {
    devEphemeralSecret = crypto.randomBytes(32).toString("hex");
  }
  return devEphemeralSecret;
}

export function enforceSigningSecretOrExit(
  isProduction = process.env.NODE_ENV === "production"
): string {
  try {
    return assertSigningSecret(isProduction);
  } catch {
    process.exit(1);
  }
}

function getSigningSecret(): string {
  return assertSigningSecret(process.env.NODE_ENV === "production");
}

export function buildArtifactObjectKey(slug: string, filename: string): string {
  if (!/^[a-z0-9-]{3,80}$/.test(slug)) {
    throw new Error(`Invalid edition slug for artifact key: ${slug}`);
  }
  const safeName = path.basename(filename);
  return assertSafeObjectKey(`artifacts/${slug}/${safeName}`);
}

export function resolveCandidateArtifactKeys(slug: string): string[] {
  if (!/^[a-z0-9-]{3,80}$/.test(slug)) return [];
  return [
    buildArtifactObjectKey(slug, `${slug}.pdf`),
    buildArtifactObjectKey(slug, `${slug}.zip`),
    buildArtifactObjectKey(slug, "course.json"),
  ];
}

export function createSignedDownloadToken(
  slug: string,
  orderCode: string,
  ttlSeconds = 7 * 24 * 60 * 60
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ slug, orderCode, exp })).toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySignedDownloadToken(
  token: string
): { slug: string; orderCode: string; exp: number } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      slug: string;
      orderCode: string;
      exp: number;
    };
    if (!data.slug || !data.orderCode || data.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function measureRuns(
  runs: ShapedRun[],
  arabicFont: PDFFont,
  latinFont: PDFFont,
  size: number
): number {
  let total = 0;
  for (const r of runs) {
    const font = r.isArabic ? arabicFont : latinFont;
    total += font.widthOfTextAtSize(r.text, size);
  }
  return total;
}

function drawShapedLine(
  page: PDFPage,
  rawLine: string,
  opts: {
    x: number;
    y: number;
    size: number;
    color: ReturnType<typeof rgb>;
    arabicFont: PDFFont;
    latinFont: PDFFont;
    align: "right" | "center" | "left";
    maxWidth: number;
    dir: "rtl" | "ltr";
  }
): void {
  const runs = shapeLineForPdf(rawLine, opts.dir);
  if (runs.length === 0) return;

  const lineWidth = measureRuns(runs, opts.arabicFont, opts.latinFont, opts.size);
  let cursorX = opts.x;
  if (opts.align === "right") {
    cursorX = opts.x + opts.maxWidth - lineWidth;
  } else if (opts.align === "center") {
    cursorX = opts.x + (opts.maxWidth - lineWidth) / 2;
  }

  for (const r of runs) {
    const font = r.isArabic ? opts.arabicFont : opts.latinFont;
    try {
      page.drawText(r.text, {
        x: cursorX,
        y: opts.y,
        size: opts.size,
        font,
        color: opts.color,
      });
      cursorX += font.widthOfTextAtSize(r.text, opts.size);
    } catch {
      // Fallback to DejaVuSans if an exotic glyph is missing in the Arabic font
      page.drawText(r.text, {
        x: cursorX,
        y: opts.y,
        size: opts.size,
        font: opts.latinFont,
        color: opts.color,
      });
      cursorX += opts.latinFont.widthOfTextAtSize(r.text, opts.size);
    }
  }
}

function wrapTextLogical(
  text: string,
  maxWidth: number,
  size: number,
  arabicFont: PDFFont,
  latinFont: PDFFont,
  dir: "rtl" | "ltr"
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      const width = measureRuns(
        shapeLineForPdf(candidate, dir),
        arabicFont,
        latinFont,
        size
      );
      if (width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

export async function generateEbookPdfBuffer(
  product: Product,
  edition: Edition,
  settings: PublicSettings
): Promise<{
  buffer: Buffer;
  filename: string;
  contentType: string;
  pages: number;
}> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const regularBytes = fs.readFileSync(
    path.join(FONTS_ROOT, "NotoNaskhArabic-Regular.ttf")
  );
  const boldBytes = fs.readFileSync(
    path.join(FONTS_ROOT, "NotoNaskhArabic-Bold.ttf")
  );
  const latinBytes = fs.readFileSync(path.join(FONTS_ROOT, "DejaVuSans.ttf"));

  const arabicRegular = await pdfDoc.embedFont(regularBytes, { subset: false });
  const arabicBold = await pdfDoc.embedFont(boldBytes, { subset: false });
  const latinFont = await pdfDoc.embedFont(latinBytes, { subset: false });

  const dir = product.language === "ar" ? "rtl" : "ltr";
  const align = dir === "rtl" ? "right" : "left";

  const PAGE_W = 595.28; // A4
  const PAGE_H = 841.89;
  const MARGIN = 56;
  const CONTENT_W = PAGE_W - MARGIN * 2;

  const NAVY = rgb(0x07 / 255, 0x0a / 255, 0x12 / 255);
  const GOLD = rgb(0xd4 / 255, 0xaf / 255, 0x37 / 255);
  const IVORY = rgb(0xf2 / 255, 0xed / 255, 0xe3 / 255);
  const PAPER = rgb(0xf7 / 255, 0xf3 / 255, 0xea / 255);
  const INK = rgb(0x16 / 255, 0x1b / 255, 0x26 / 255);
  const MUTED = rgb(0x5b / 255, 0x62 / 255, 0x70 / 255);
  const LINE = rgb(0xc9 / 255, 0xb8 / 255, 0x89 / 255);

  // Page 1: Navy & Gold Cover Page
  const cover = pdfDoc.addPage([PAGE_W, PAGE_H]);
  cover.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: NAVY });
  // 6pt Gold spine on the inline-start edge
  const spineX = dir === "rtl" ? PAGE_W - 10 : 0;
  cover.drawRectangle({ x: spineX, y: 0, width: 10, height: PAGE_H, color: GOLD });

  // Wordmark
  drawShapedLine(cover, "MEDAD", {
    x: MARGIN,
    y: PAGE_H - 96,
    size: 13,
    color: GOLD,
    arabicFont: arabicBold,
    latinFont,
    align: "center",
    maxWidth: CONTENT_W,
    dir: "ltr",
  });

  // 36pt gold rule
  cover.drawRectangle({
    x: (PAGE_W - 44) / 2,
    y: PAGE_H - 120,
    width: 44,
    height: 2,
    color: GOLD,
  });

  // Title wrapped
  const titleLines = wrapTextLogical(
    edition.title,
    CONTENT_W - 40,
    34,
    arabicBold,
    latinFont,
    dir
  ).slice(0, 4);

  let titleY = PAGE_H * 0.58;
  for (const line of titleLines) {
    drawShapedLine(cover, line, {
      x: MARGIN + 20,
      y: titleY,
      size: 34,
      color: IVORY,
      arabicFont: arabicBold,
      latinFont,
      align: "center",
      maxWidth: CONTENT_W - 40,
      dir,
    });
    titleY -= 50;
  }

  if (edition.subtitle) {
    const subLines = wrapTextLogical(
      edition.subtitle,
      CONTENT_W - 60,
      14,
      arabicRegular,
      latinFont,
      dir
    ).slice(0, 3);
    let sy = titleY - 12;
    for (const s of subLines) {
      drawShapedLine(cover, s, {
        x: MARGIN + 30,
        y: sy,
        size: 14,
        color: rgb(0xc9 / 255, 0xc3 / 255, 0xb6 / 255),
        arabicFont: arabicRegular,
        latinFont,
        align: "center",
        maxWidth: CONTENT_W - 60,
        dir,
      });
      sy -= 24;
    }
  }

  // Footer rule & metadata
  cover.drawRectangle({
    x: MARGIN,
    y: 92,
    width: CONTENT_W,
    height: 0.75,
    color: GOLD,
  });
  drawShapedLine(cover, edition.format || "PDF", {
    x: MARGIN,
    y: 68,
    size: 11,
    color: GOLD,
    arabicFont: arabicRegular,
    latinFont,
    align: dir === "rtl" ? "right" : "left",
    maxWidth: CONTENT_W,
    dir,
  });
  drawShapedLine(
    cover,
    `${product.items.length} ${product.language === "ar" ? "فصول" : "Chapters"}`,
    {
      x: MARGIN,
      y: 68,
      size: 11,
      color: IVORY,
      arabicFont: arabicRegular,
      latinFont,
      align: dir === "rtl" ? "left" : "right",
      maxWidth: CONTENT_W,
      dir,
    }
  );

  // Content pages
  let pageCount = 1;
  const chapters = product.items;

  for (let idx = 0; idx < chapters.length; idx++) {
    const item = chapters[idx];
    const chapterTitle = isContentChapterItem(item)
      ? item.title
      : isPackAssetItem(item)
        ? item.name
        : `Item ${idx + 1}`;
    const chapterBody = isContentChapterItem(item)
      ? item.body
      : isPackAssetItem(item)
        ? item.note
        : "";
    const takeaway = isContentChapterItem(item) ? item.keyTakeaway : "";

    let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    pageCount++;
    page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: PAPER });

    // Top thin rule
    page.drawRectangle({
      x: MARGIN,
      y: PAGE_H - 42,
      width: CONTENT_W,
      height: 0.6,
      color: LINE,
    });

    const addFooter = (p: PDFPage, pNum: number) => {
      p.drawRectangle({
        x: MARGIN,
        y: 54,
        width: CONTENT_W,
        height: 0.6,
        color: LINE,
      });
      drawShapedLine(p, edition.title, {
        x: MARGIN,
        y: 34,
        size: 9.5,
        color: MUTED,
        arabicFont: arabicRegular,
        latinFont,
        align: dir === "rtl" ? "right" : "left",
        maxWidth: CONTENT_W,
        dir,
      });
      drawShapedLine(p, String(pNum), {
        x: MARGIN,
        y: 34,
        size: 9.5,
        color: MUTED,
        arabicFont: arabicRegular,
        latinFont,
        align: dir === "rtl" ? "left" : "right",
        maxWidth: CONTENT_W,
        dir: "ltr",
      });
    };

    let y = PAGE_H - 86;
    const labelText =
      product.language === "ar" ? `الفصل ${idx + 1}` : `Chapter ${idx + 1}`;
    drawShapedLine(page, labelText, {
      x: MARGIN,
      y,
      size: 11,
      color: rgb(0xa8 / 255, 0x84 / 255, 0x2a / 255),
      arabicFont: arabicBold,
      latinFont,
      align,
      maxWidth: CONTENT_W,
      dir,
    });
    y -= 28;

    const hLines = wrapTextLogical(
      chapterTitle,
      CONTENT_W,
      20,
      arabicBold,
      latinFont,
      dir
    );
    for (const hl of hLines) {
      drawShapedLine(page, hl, {
        x: MARGIN,
        y,
        size: 20,
        color: INK,
        arabicFont: arabicBold,
        latinFont,
        align,
        maxWidth: CONTENT_W,
        dir,
      });
      y -= 30;
    }

    // Gold hairline under chapter heading
    page.drawRectangle({
      x: dir === "rtl" ? PAGE_W - MARGIN - 42 : MARGIN,
      y: y + 10,
      width: 42,
      height: 1.5,
      color: GOLD,
    });
    y -= 18;

    const bodyLines = wrapTextLogical(
      chapterBody,
      CONTENT_W,
      12.5,
      arabicRegular,
      latinFont,
      dir
    );
    for (const bl of bodyLines) {
      if (y < 120) {
        addFooter(page, pageCount);
        page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        pageCount++;
        page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: PAPER });
        page.drawRectangle({
          x: MARGIN,
          y: PAGE_H - 42,
          width: CONTENT_W,
          height: 0.6,
          color: LINE,
        });
        y = PAGE_H - 78;
      }
      if (bl === "") {
        y -= 10;
        continue;
      }
      drawShapedLine(page, bl, {
        x: MARGIN,
        y,
        size: 12.5,
        color: INK,
        arabicFont: arabicRegular,
        latinFont,
        align,
        maxWidth: CONTENT_W,
        dir,
      });
      y -= 22;
    }

    if (takeaway) {
      y -= 14;
      const tkLines = wrapTextLogical(
        takeaway,
        CONTENT_W - 28,
        11.5,
        arabicRegular,
        latinFont,
        dir
      );
      const boxH = tkLines.length * 20 + 34;
      if (y - boxH < 80) {
        addFooter(page, pageCount);
        page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        pageCount++;
        page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: PAPER });
        y = PAGE_H - 80;
      }
      page.drawRectangle({
        x: MARGIN,
        y: y - boxH,
        width: CONTENT_W,
        height: boxH,
        color: rgb(0xee / 255, 0xe7 / 255, 0xd6 / 255),
        borderColor: GOLD,
        borderWidth: 0.75,
      });
      drawShapedLine(
        page,
        product.language === "ar" ? "الخلاصة العملية" : "Key Takeaway",
        {
          x: MARGIN + 14,
          y: y - 20,
          size: 10.5,
          color: rgb(0xa8 / 255, 0x84 / 255, 0x2a / 255),
          arabicFont: arabicBold,
          latinFont,
          align,
          maxWidth: CONTENT_W - 28,
          dir,
        }
      );
      let ty = y - 40;
      for (const tl of tkLines) {
        drawShapedLine(page, tl, {
          x: MARGIN + 14,
          y: ty,
          size: 11.5,
          color: INK,
          arabicFont: arabicRegular,
          latinFont,
          align,
          maxWidth: CONTENT_W - 28,
          dir,
        });
        ty -= 20;
      }
    }

    addFooter(page, pageCount);
  }

  // Final license page
  const licPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
  pageCount++;
  licPage.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: PAPER });
  drawShapedLine(
    licPage,
    product.language === "ar" ? "الترخيص والحقوق" : "License & Rights",
    {
      x: MARGIN,
      y: PAGE_H - 120,
      size: 18,
      color: INK,
      arabicFont: arabicBold,
      latinFont,
      align,
      maxWidth: CONTENT_W,
      dir,
    }
  );
  const licLine =
    settings.licenseLine ||
    "MIDAD (MEDAD) digital license — personal or approved commercial use.";
  const licWrapped = wrapTextLogical(
    licLine,
    CONTENT_W,
    12,
    arabicRegular,
    latinFont,
    dir
  );
  let ly = PAGE_H - 160;
  for (const l of licWrapped) {
    drawShapedLine(licPage, l, {
      x: MARGIN,
      y: ly,
      size: 12,
      color: MUTED,
      arabicFont: arabicRegular,
      latinFont,
      align,
      maxWidth: CONTENT_W,
      dir,
    });
    ly -= 22;
  }

  pdfDoc.setTitle(edition.title);
  pdfDoc.setAuthor("MIDAD (MEDAD)");
  pdfDoc.setSubject(edition.subtitle || edition.description);

  const bytes = await pdfDoc.save();
  const filename = `${edition.slug}.pdf`;
  return {
    buffer: Buffer.from(bytes),
    filename,
    contentType: "application/pdf",
    pages: pageCount,
  };
}

export async function generateEbookPdf(
  product: Product,
  edition: Edition,
  settings: PublicSettings
): Promise<{
  storageKey: string;
  relativePath: string;
  filename: string;
  contentType: string;
  bytes: number;
  sha256: string;
  pages: number;
}> {
  const built = await generateEbookPdfBuffer(product, edition, settings);
  const storageKey = buildArtifactObjectKey(edition.slug, built.filename);
  const uploaded = await putArtifactObject(storageKey, built.buffer, built.contentType);

  return {
    storageKey: uploaded.key,
    relativePath: uploaded.key,
    filename: built.filename,
    contentType: built.contentType,
    bytes: uploaded.bytes,
    sha256: uploaded.sha256,
    pages: built.pages,
  };
}

export async function generatePackZipBuffer(
  product: Product,
  edition: Edition,
  settings: PublicSettings
): Promise<{
  buffer: Buffer;
  filename: string;
  contentType: string;
  fileCount: number;
}> {
  const zip = new JSZip();
  const licenseLine =
    settings.licenseLine ||
    "MIDAD (MEDAD) — Digital License attached from store settings.";

  const readmeLines = [
    `MIDAD | مداد`,
    `Product: ${edition.title} (${edition.titleEn})`,
    `Type: ${edition.type}`,
    `Edition Slug: ${edition.slug}`,
    ``,
    `Description:`,
    edition.description,
    ``,
    `License:`,
    licenseLine,
    ``,
    `Included Items (${product.items.length}):`,
    ...product.items.map((item, i) => {
      if (isPackAssetItem(item)) return `${i + 1}. ${item.name} — ${item.note}`;
      return `${i + 1}. ${item.title}`;
    }),
  ];

  zip.file("README.txt", readmeLines.join("\n"));

  const itemsFolder = zip.folder("items");
  product.items.forEach((item, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    if (isPackAssetItem(item)) {
      const safeName = item.name
        .replace(/[^\p{L}\p{N}\s_-]/gu, "")
        .trim()
        .slice(0, 48)
        .replace(/\s+/g, "_");
      const content = `# ${item.name}\n\n${item.note}\n\n---\n${licenseLine}\n`;
      itemsFolder?.file(`${num}_${safeName || "item"}.md`, content);
    } else {
      const content = `# ${item.title}\n\n${item.body}\n\n## Key Takeaway\n${item.keyTakeaway}\n`;
      itemsFolder?.file(`${num}_chapter.md`, content);
    }
  });

  zip.file(
    "manifest.json",
    JSON.stringify(
      {
        slug: edition.slug,
        type: edition.type,
        title: edition.title,
        titleEn: edition.titleEn,
        itemCount: product.items.length,
        licenseLine,
        generatedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );

  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  const filename = `${edition.slug}.zip`;
  return {
    buffer: buf,
    filename,
    contentType: "application/zip",
    fileCount: product.items.length + 2,
  };
}

export async function generatePackZip(
  product: Product,
  edition: Edition,
  settings: PublicSettings
): Promise<{
  storageKey: string;
  relativePath: string;
  filename: string;
  contentType: string;
  bytes: number;
  sha256: string;
  fileCount: number;
}> {
  const built = await generatePackZipBuffer(product, edition, settings);
  const storageKey = buildArtifactObjectKey(edition.slug, built.filename);
  const uploaded = await putArtifactObject(storageKey, built.buffer, built.contentType);

  return {
    storageKey: uploaded.key,
    relativePath: uploaded.key,
    filename: built.filename,
    contentType: built.contentType,
    bytes: uploaded.bytes,
    sha256: uploaded.sha256,
    fileCount: built.fileCount,
  };
}

export async function generateCourseBuffer(
  product: Product,
  edition: Edition,
  settings: PublicSettings
): Promise<{
  buffer: Buffer;
  filename: string;
  contentType: string;
}> {
  const payload = {
    slug: edition.slug,
    type: "course",
    title: edition.title,
    titleEn: edition.titleEn,
    subtitle: edition.subtitle,
    description: edition.description,
    licenseLine: settings.licenseLine,
    lessons: product.items.map((item, idx) => ({
      index: idx + 1,
      title: isContentChapterItem(item) ? item.title : item.name,
      body: isContentChapterItem(item) ? item.body : item.note,
      keyTakeaway: isContentChapterItem(item) ? item.keyTakeaway : "",
    })),
    updatedAt: new Date().toISOString(),
  };
  const json = JSON.stringify(payload, null, 2);
  return {
    buffer: Buffer.from(json, "utf8"),
    filename: "course.json",
    contentType: "application/json; charset=utf-8",
  };
}

export async function generateCourseArtifact(
  product: Product,
  edition: Edition,
  settings: PublicSettings
): Promise<{
  storageKey: string;
  relativePath: string;
  filename: string;
  contentType: string;
  bytes: number;
  sha256: string;
}> {
  const built = await generateCourseBuffer(product, edition, settings);
  const storageKey = buildArtifactObjectKey(edition.slug, built.filename);
  const uploaded = await putArtifactObject(storageKey, built.buffer, built.contentType);
  return {
    storageKey: uploaded.key,
    relativePath: uploaded.key,
    filename: built.filename,
    contentType: built.contentType,
    bytes: uploaded.bytes,
    sha256: uploaded.sha256,
  };
}

export async function buildEditionArtifactBuffer(
  product: Product,
  edition: Edition,
  settings: PublicSettings
): Promise<{
  buffer: Buffer;
  filename: string;
  contentType: string;
  pages: number;
  artifactKind: string;
}> {
  if (product.type === "ebook") {
    const res = await generateEbookPdfBuffer(product, edition, settings);
    return {
      buffer: res.buffer,
      filename: res.filename,
      contentType: res.contentType,
      pages: res.pages,
      artifactKind: "pdf",
    };
  }
  if (product.type === "course") {
    const res = await generateCourseBuffer(product, edition, settings);
    return {
      buffer: res.buffer,
      filename: res.filename,
      contentType: res.contentType,
      pages: product.items.length,
      artifactKind: "course",
    };
  }
  const res = await generatePackZipBuffer(product, edition, settings);
  return {
    buffer: res.buffer,
    filename: res.filename,
    contentType: res.contentType,
    pages: product.items.length,
    artifactKind: "zip",
  };
}

export async function buildEditionArtifact(
  product: Product,
  edition: Edition,
  settings: PublicSettings
): Promise<{
  storageKey: string;
  relativePath: string;
  filename: string;
  contentType: string;
  pages: number;
  artifactKind: string;
  bytes: number;
  sha256: string;
}> {
  const built = await buildEditionArtifactBuffer(product, edition, settings);
  const storageKey = buildArtifactObjectKey(edition.slug, built.filename);
  const uploaded = await putArtifactObject(storageKey, built.buffer, built.contentType);
  return {
    storageKey: uploaded.key,
    relativePath: uploaded.key,
    filename: built.filename,
    contentType: built.contentType,
    pages: built.pages,
    artifactKind: built.artifactKind,
    bytes: uploaded.bytes,
    sha256: uploaded.sha256,
  };
}
