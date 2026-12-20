import { isContentChapterItem, type ProductItem } from "../shared/types";

const MAX_IMAGE_BYTES = 350 * 1024;

function dataUrlByteSize(url: string): number {
  const comma = url.indexOf(",");
  if (comma === -1) return 0;
  return Math.floor(((url.length - comma - 1) * 3) / 4);
}

/**
 * Exports a canvas as JPEG base64 data URL capped at 350 KB by lowering quality
 * (never truncating). SVG data URLs are never emitted.
 */
function exportCappedJpeg(canvas: HTMLCanvasElement, initialQuality = 0.86): string {
  let quality = initialQuality;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  while (dataUrlByteSize(dataUrl) > MAX_IMAGE_BYTES && quality > 0.42) {
    quality -= 0.06;
    dataUrl = canvas.toDataURL("image/jpeg", Math.max(quality, 0.4));
  }
  return dataUrl;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (lines.length >= maxLines) break;
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      if (lines.length > 0 && lines[lines.length - 1] !== "") {
        lines.push("");
      }
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        if (lines.length >= maxLines) return lines;
        current = words[i];
      }
    }
    if (lines.length < maxLines) {
      lines.push(current);
    }
  }
  return lines.slice(0, maxLines);
}

export interface CoverRenderInput {
  title: string;
  subtitle?: string;
  formatLabel: string;
  itemCountLabel: string;
  language: "ar" | "en";
}

/**
 * Part 6 cover spec: 900x1125 (4:5), panel gradient ground, 5px gold spine on
 * inline-start edge, "MEDAD" 9px tracked top, 26px gold rule, title in Noto Naskh
 * 78px ivory wrapped <= 4 lines centered, optional subtitle text-2, footer row.
 */
export function renderCoverCanvasDataUrl(input: CoverRenderInput): string {
  const W = 900;
  const H = 1125;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // Panel gradient ground
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, "#131A28");
  grad.addColorStop(0.55, "#0F1420");
  grad.addColorStop(1, "#070A12");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural border hairline
  ctx.strokeStyle = "rgba(212, 175, 55, 0.22)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  // 5px gold spine on inline-start edge (right in RTL ar, left in LTR en)
  ctx.fillStyle = "#D4AF37";
  const spineX = input.language === "ar" ? W - 5 : 0;
  ctx.fillRect(spineX, 0, 5, H);

  // MEDAD tracked wordmark at top (9px tracked)
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.direction = "ltr";
  ctx.fillStyle = "#D4AF37";
  ctx.font = '600 9px "Noto Kufi Arabic", system-ui, sans-serif';
  // Manual letter spacing for canvas consistency across browsers
  const word = "MEDAD";
  const tracking = 4.2;
  const chars = word.split("");
  const widths = chars.map((c) => ctx.measureText(c).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + tracking * (chars.length - 1);
  let wx = (W - totalW) / 2;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], wx + widths[i] / 2, 128);
    wx += widths[i] + tracking;
  }

  // 26px gold rule
  ctx.fillStyle = "#D4AF37";
  ctx.fillRect((W - 26) / 2, 162, 26, 2);

  // Title in Noto Naskh Arabic 78px ivory wrapped to <= 4 lines centered
  ctx.direction = input.language === "ar" ? "rtl" : "ltr";
  ctx.fillStyle = "#F2EDE3";
  ctx.font = '700 78px "Noto Naskh Arabic", Georgia, serif';
  const titleLines = wrapCanvasText(ctx, input.title || "مداد", W - 150, 4);
  const lineH = 104;
  const blockH = titleLines.length * lineH;
  let ty = (H - blockH) / 2 + 24;
  for (const line of titleLines) {
    ctx.fillText(line, W / 2, ty);
    ty += lineH;
  }

  // Optional subtitle in text-2
  if (input.subtitle?.trim()) {
    ctx.fillStyle = "#C9C3B6";
    ctx.font = '400 26px "Noto Sans Arabic", system-ui, sans-serif';
    const subLines = wrapCanvasText(ctx, input.subtitle.trim(), W - 180, 2);
    let sy = ty + 28;
    for (const s of subLines) {
      ctx.fillText(s, W / 2, sy);
      sy += 38;
    }
  }

  // Footer hairline & metadata row
  ctx.strokeStyle = "rgba(212, 175, 55, 0.28)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(84, H - 122);
  ctx.lineTo(W - 84, H - 122);
  ctx.stroke();

  ctx.font = '500 22px "Noto Kufi Arabic", "Noto Sans Arabic", sans-serif';
  if (input.language === "ar") {
    ctx.fillStyle = "#D4AF37";
    ctx.textAlign = "right";
    ctx.fillText(input.formatLabel, W - 84, H - 82);
    ctx.fillStyle = "#C9C3B6";
    ctx.textAlign = "left";
    ctx.fillText(input.itemCountLabel, 84, H - 82);
  } else {
    ctx.fillStyle = "#D4AF37";
    ctx.textAlign = "left";
    ctx.fillText(input.formatLabel, 84, H - 82);
    ctx.fillStyle = "#C9C3B6";
    ctx.textAlign = "right";
    ctx.fillText(input.itemCountLabel, W - 84, H - 82);
  }

  return exportCappedJpeg(canvas, 0.86);
}

/**
 * Part 6 preview page spec: 800x1066, ivory paper on a dark ground,
 * item title at 34px, body at 22px wrapped to 22 lines, hairline footer with
 * product title and page number.
 */
export function renderPreviewPageDataUrl(opts: {
  productTitle: string;
  item: ProductItem;
  pageNumber: number;
  language: "ar" | "en";
}): string {
  const W = 800;
  const H = 1066;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // Dark ground frame
  ctx.fillStyle = "#070A12";
  ctx.fillRect(0, 0, W, H);

  // Ivory paper sheet
  const pad = 28;
  ctx.fillStyle = "#F2EDE3";
  ctx.fillRect(pad, pad, W - pad * 2, H - pad * 2);

  // Subtle gold top rule on paper
  ctx.fillStyle = "#D4AF37";
  ctx.fillRect(pad + 44, pad + 44, 38, 2);

  const dir = opts.language === "ar" ? "rtl" : "ltr";
  ctx.direction = dir;
  const textX = dir === "rtl" ? W - pad - 44 : pad + 44;
  const maxTextW = W - (pad + 44) * 2;
  ctx.textAlign = dir === "rtl" ? "right" : "left";
  ctx.textBaseline = "top";

  const title = isContentChapterItem(opts.item) ? opts.item.title : opts.item.name;
  const body = isContentChapterItem(opts.item)
    ? `${opts.item.body}${opts.item.keyTakeaway ? `\n\n${opts.item.keyTakeaway}` : ""}`
    : opts.item.note;

  // Item title at 34px
  ctx.fillStyle = "#0F1420";
  ctx.font = '700 34px "Noto Naskh Arabic", Georgia, serif';
  const titleLines = wrapCanvasText(ctx, title, maxTextW, 2);
  let y = pad + 68;
  for (const tl of titleLines) {
    ctx.fillText(tl, textX, y);
    y += 48;
  }

  // Soft rule between title and body
  y += 12;
  ctx.strokeStyle = "rgba(15, 20, 32, 0.14)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad + 44, y);
  ctx.lineTo(W - pad - 44, y);
  ctx.stroke();
  y += 26;

  // Body at 22px wrapped to 22 lines
  ctx.fillStyle = "#1E2430";
  ctx.font = '400 22px "Noto Sans Arabic", system-ui, sans-serif';
  const bodyLines = wrapCanvasText(ctx, body, maxTextW, 22);
  for (const bl of bodyLines) {
    if (bl === "") {
      y += 14;
      continue;
    }
    if (y > H - pad - 92) break;
    ctx.fillText(bl, textX, y);
    y += 33;
  }

  // Hairline footer with product title and page number
  const footerY = H - pad - 62;
  ctx.strokeStyle = "rgba(168, 132, 42, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad + 44, footerY);
  ctx.lineTo(W - pad - 44, footerY);
  ctx.stroke();

  ctx.textBaseline = "middle";
  ctx.fillStyle = "#626978";
  ctx.font = '500 16px "Noto Sans Arabic", system-ui, sans-serif';
  if (dir === "rtl") {
    ctx.textAlign = "right";
    ctx.fillText(opts.productTitle, W - pad - 44, footerY + 26);
    ctx.textAlign = "left";
    ctx.fillText(String(opts.pageNumber), pad + 44, footerY + 26);
  } else {
    ctx.textAlign = "left";
    ctx.fillText(opts.productTitle, pad + 44, footerY + 26);
    ctx.textAlign = "right";
    ctx.fillText(String(opts.pageNumber), W - pad - 44, footerY + 26);
  }

  return exportCappedJpeg(canvas, 0.86);
}

export function generateAllProductVisuals(opts: {
  title: string;
  subtitle?: string;
  formatLabel: string;
  itemCountLabel: string;
  language: "ar" | "en";
  items: ProductItem[];
}): { coverImageUrl: string; previewImages: string[] } {
  const coverImageUrl = renderCoverCanvasDataUrl({
    title: opts.title,
    subtitle: opts.subtitle,
    formatLabel: opts.formatLabel,
    itemCountLabel: opts.itemCountLabel,
    language: opts.language,
  });

  const fallbackItems: ProductItem[] = [
    {
      title: opts.language === "ar" ? "نظرة عامة" : "Overview",
      body: opts.subtitle || opts.title,
      keyTakeaway: "",
    },
    {
      title: opts.language === "ar" ? "المحتوى الأساسي" : "Core Content",
      body: opts.title,
      keyTakeaway: "",
    },
    {
      title: opts.language === "ar" ? "التطبيق العملي" : "Practical Guide",
      body: opts.title,
      keyTakeaway: "",
    },
  ];

  const sourceItems = [0, 1, 2].map((i) => opts.items[i] ?? fallbackItems[i]);
  const previewImages = sourceItems.map((item, idx) =>
    renderPreviewPageDataUrl({
      productTitle: opts.title,
      item,
      pageNumber: idx + 1,
      language: opts.language,
    })
  );

  return { coverImageUrl, previewImages };
}
