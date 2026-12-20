import { GoogleGenAI } from "@google/genai";
import {
  getGeminiJsonSchema,
  validateGeneratedProduct,
} from "../src/shared/schemas.ts";
import {
  PRODUCT_TYPE_META,
  TARGET_MARKET_LABELS,
  type ProductLanguage,
  type ProductType,
  type PublicSettings,
  type TargetMarket,
} from "../src/shared/types.ts";

export interface GenerateDraftInput {
  type: ProductType;
  title: string;
  description: string;
  language: ProductLanguage;
  targetMarket: TargetMarket;
  itemCount: number;
  settings: PublicSettings;
}

const DEFAULT_MODEL = "gemini-helium";

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function buildSystemInstruction(settings: PublicSettings): string {
  const facts = [
    `brandName: ${settings.brandName || "MIDAD (مداد)"}`,
    settings.supportEmail ? `supportEmail: ${settings.supportEmail}` : null,
    settings.licenseLine ? `licenseLine: ${settings.licenseLine}` : null,
    settings.refundPolicy ? `refundPolicy: ${settings.refundPolicy}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  return [
    "You are the MIDAD (مداد) digital product factory engine.",
    "RULES (mandatory):",
    "- Facts about the business come from settings only.",
    "- Never invent prices, counts, delivery times or claims.",
    "- Content is original.",
    "- Arabic output is Modern Standard Arabic for the product body.",
    "- Return strictly valid JSON matching the requested schema.",
    "",
    "Verified business settings:",
    facts,
  ].join("\n");
}

function buildUserPrompt(input: GenerateDraftInput): string {
  const meta = PRODUCT_TYPE_META[input.type];
  const market = TARGET_MARKET_LABELS[input.targetMarket];
  const itemShape = meta.isLongForm
    ? `Each item in "items" must have: "title", "body" (rich, practical, 2-4 crisp paragraphs), "keyTakeaway".`
    : `Each item in "items" must have: "name", "note" (clear deliverable spec and practical use note).`;

  return [
    `Create a complete, original digital product draft.`,
    `Type: ${input.type} (${meta.labelEn} / ${meta.labelAr})`,
    `Working title: ${input.title}`,
    `Brief: ${input.description}`,
    `Primary language: ${input.language === "ar" ? "Arabic (Modern Standard Arabic)" : "English"}`,
    `Target market: ${market.en} (${market.ar})`,
    `Exact number of items: ${input.itemCount}`,
    itemShape,
    `Include 3 to 5 concise buyer-facing "features" lines without inventing prices or delivery times.`,
  ].join("\n");
}

export async function generateProductDraft(
  input: GenerateDraftInput
): Promise<{
  data: Record<string, unknown>;
  attempts: number;
  model: string;
}> {
  const ai = getClient();
  const schema = getGeminiJsonSchema(input.type);
  const systemInstruction = buildSystemInstruction(input.settings);
  const basePrompt = buildUserPrompt(input);

  let lastError = "";

  for (let attempt = 1; attempt <= 2; attempt++) {
    const prompt =
      attempt === 1
        ? basePrompt
        : `${basePrompt}\n\nYour previous JSON output failed strict schema validation with error:\n${lastError}\nFix all errors and return strictly valid JSON matching the schema with ${input.itemCount} items.`;

    const interaction = await ai.interactions.create({
      model: DEFAULT_MODEL,
      system_instruction: systemInstruction,
      input: prompt,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema,
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      lastError = "Model returned empty output";
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      lastError = `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`;
      continue;
    }

    const validation = validateGeneratedProduct(input.type, parsed);
    if (validation.ok) {
      return { data: validation.data, attempts: attempt, model: DEFAULT_MODEL };
    }
    lastError = validation.error;
  }

  throw new Error(
    `فشل التحقق من بنية المنتج المُولّد بعد محاولتين (${lastError}). تم الاحتفاظ بالمنتج كمسودة.`
  );
}
