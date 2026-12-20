import bidiFactory from "bidi-js";

const bidi = bidiFactory();

/**
 * Arabic Presentation Forms-B mapping:
 * [isolated, final, initial, medial]
 */
const ARABIC_FORMS: Record<number, [number, number, number?, number?]> = {
  0x0621: [0xfe80, 0xfe80], // hamza
  0x0622: [0xfe81, 0xfe82], // alef madda
  0x0623: [0xfe83, 0xfe84], // alef hamza above
  0x0624: [0xfe85, 0xfe86], // waw hamza
  0x0625: [0xfe87, 0xfe88], // alef hamza below
  0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c], // yeh hamza
  0x0627: [0xfe8d, 0xfe8e], // alef
  0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92], // beh
  0x0629: [0xfe93, 0xfe94], // teh marbuta
  0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98], // teh
  0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c], // theh
  0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0], // jeem
  0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4], // hah
  0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8], // khah
  0x062f: [0xfea9, 0xfeaa], // dal
  0x0630: [0xfeab, 0xfeac], // thal
  0x0631: [0xfead, 0xfeae], // reh
  0x0632: [0xfeaf, 0xfeb0], // zain
  0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4], // seen
  0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8], // sheen
  0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc], // sad
  0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0], // dad
  0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4], // tah
  0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8], // zah
  0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc], // ain
  0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0], // ghain
  0x0640: [0x0640, 0x0640, 0x0640, 0x0640], // tatweel
  0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4], // feh
  0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8], // qaf
  0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc], // kaf
  0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0], // lam
  0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4], // meem
  0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8], // noon
  0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec], // heh
  0x0648: [0xfeed, 0xfeee], // waw
  0x0649: [0xfeef, 0xfef0], // alef maksura
  0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4], // yeh
};

const LAM_ALEF_LIGATURES: Record<number, [number, number]> = {
  0x0622: [0xfef5, 0xfef6], // lam + alef madda
  0x0623: [0xfef7, 0xfef8], // lam + alef hamza above
  0x0625: [0xfef9, 0xfefa], // lam + alef hamza below
  0x0627: [0xfefb, 0xfefc], // lam + alef
};

const TASHKEEL_RE = /[\u064B-\u065F\u0670]/g;

function connectsLeft(code: number): boolean {
  if (code === 0x0640) return true;
  const entry = ARABIC_FORMS[code];
  return Boolean(entry && entry[2] !== undefined);
}

function connectsRight(code: number): boolean {
  if (code === 0x0640) return true;
  return Boolean(ARABIC_FORMS[code]);
}

/**
 * Converts logical Arabic text into connected Arabic Presentation Forms-B glyphs,
 * including Lam-Alef ligatures.
 */
export function shapeArabicWord(input: string): string {
  const clean = input.replace(TASHKEEL_RE, "");
  const chars = Array.from(clean);
  const out: string[] = [];

  for (let i = 0; i < chars.length; i++) {
    const code = chars[i].codePointAt(0)!;
    const prevCode = i > 0 ? chars[i - 1].codePointAt(0)! : -1;
    const nextCode = i + 1 < chars.length ? chars[i + 1].codePointAt(0)! : -1;

    // Handle Lam + Alef ligatures
    if (code === 0x0644 && nextCode in LAM_ALEF_LIGATURES) {
      const [iso, fin] = LAM_ALEF_LIGATURES[nextCode];
      const joinedFromPrev = prevCode >= 0 && connectsLeft(prevCode);
      out.push(String.fromCodePoint(joinedFromPrev ? fin : iso));
      i++; // skip alef
      continue;
    }

    const forms = ARABIC_FORMS[code];
    if (!forms) {
      out.push(chars[i]);
      continue;
    }

    const joinPrev = prevCode >= 0 && connectsLeft(prevCode) && connectsRight(code);
    const joinNext =
      nextCode >= 0 &&
      connectsLeft(code) &&
      connectsRight(nextCode) &&
      !(code === 0x0644 && nextCode in LAM_ALEF_LIGATURES);

    let chosen = forms[0];
    if (joinPrev && joinNext && forms[3] !== undefined) {
      chosen = forms[3]; // medial
    } else if (joinPrev && !joinNext) {
      chosen = forms[1]; // final
    } else if (!joinPrev && joinNext && forms[2] !== undefined) {
      chosen = forms[2]; // initial
    } else {
      chosen = forms[0]; // isolated
    }
    out.push(String.fromCodePoint(chosen));
  }

  return out.join("");
}

export function hasArabic(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(
    text
  );
}

export interface ShapedRun {
  text: string;
  isArabic: boolean;
}

/**
 * Shapes Arabic letters into connected Presentation Forms-B AND applies Unicode
 * BiDi reordering for visual left-to-right PDF drawing of an RTL line.
 */
export function shapeLineForPdf(line: string, baseDir: "rtl" | "ltr" = "rtl"): ShapedRun[] {
  const shapedLogical = shapeArabicWord(line);
  if (!shapedLogical) return [];

  const embeddingLevels = bidi.getEmbeddingLevels(shapedLogical, baseDir);
  const flips = bidi.getReorderedIndices(shapedLogical, embeddingLevels);
  const chars = Array.from(shapedLogical);
  const mirrorPairs: Record<string, string> = {
    "(": ")",
    ")": "(",
    "[": "]",
    "]": "[",
    "{": "}",
    "}": "{",
    "«": "»",
    "»": "«",
  };

  // Group contiguous characters by whether they need the Arabic font or DejaVuSans
  const runs: ShapedRun[] = [];
  for (let i = 0; i < flips.length; i++) {
    const idx = flips[i];
    const level = embeddingLevels.levels[idx];
    let ch = chars[idx];
    if (level % 2 === 1 && mirrorPairs[ch]) {
      ch = mirrorPairs[ch];
    }
    const code = ch.codePointAt(0)!;
    const isArabGlyph =
      (code >= 0x0600 && code <= 0x06ff) ||
      (code >= 0xfb50 && code <= 0xfdff) ||
      (code >= 0xfe70 && code <= 0xfeff);

    const isSpace = ch === " ";
    const last = runs[runs.length - 1];
    if (last && (last.isArabic === isArabGlyph || (isSpace && last.isArabic))) {
      last.text += ch;
    } else if (last && isSpace && !last.isArabic) {
      last.text += ch;
    } else {
      runs.push({ text: ch, isArabic: isArabGlyph });
    }
  }
  return runs;
}

export function shapeArabicVisualString(line: string, baseDir: "rtl" | "ltr" = "rtl"): string {
  return shapeLineForPdf(line, baseDir)
    .map((r) => r.text)
    .join("");
}
