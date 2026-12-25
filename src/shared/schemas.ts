import { z } from "zod";
import { PRODUCT_TYPE_META, type ProductType } from "./types.ts";

export const chapterItemSchema = z.object({
  title: z.string().min(2).max(160),
  body: z.string().min(20).max(6000),
  keyTakeaway: z.string().min(5).max(400),
});

export const packItemSchema = z.object({
  name: z.string().min(2).max(160),
  note: z.string().min(5).max(600),
});

const baseGeneratedFields = {
  title: z.string().min(2).max(180),
  titleEn: z.string().min(2).max(180),
  subtitle: z.string().min(2).max(240),
  description: z.string().min(10).max(1800),
  descriptionEn: z.string().min(10).max(1800),
  features: z.array(z.string().min(2).max(140)).min(2).max(6),
};

export const longFormProductSchema = z.object({
  ...baseGeneratedFields,
  items: z.array(chapterItemSchema).min(3).max(24),
});

export const packProductSchema = z.object({
  ...baseGeneratedFields,
  items: z.array(packItemSchema).min(3).max(40),
});

export const GENERATED_SCHEMAS: Record<ProductType, z.ZodTypeAny> = {
  physical: packProductSchema,
  ebook: longFormProductSchema,
  course: longFormProductSchema,
  digital: packProductSchema,
  bundle: packProductSchema,
  social_pack: packProductSchema,
  template: packProductSchema,
};

export function validateGeneratedProduct(type: ProductType, payload: unknown):
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string } {
  const schema = GENERATED_SCHEMAS[type];
  const res = schema.safeParse(payload);
  if (res.success) {
    return { ok: true, data: res.data as Record<string, unknown> };
  }
  const issues = res.error.issues
    .slice(0, 6)
    .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
    .join("; ");
  return { ok: false, error: issues };
}

/**
 * Standard JSON Schema (lowercase types) passed directly to Gemini Interactions API
 * response_format: { type: "text", mime_type: "application/json", schema }.
 */
export function getGeminiJsonSchema(type: ProductType): Record<string, unknown> {
  const isLong = PRODUCT_TYPE_META[type].isLongForm;
  const itemSchema = isLong
    ? {
        type: "object",
        properties: {
          title: { type: "string" },
          body: { type: "string" },
          keyTakeaway: { type: "string" },
        },
        required: ["title", "body", "keyTakeaway"],
      }
    : {
        type: "object",
        properties: {
          name: { type: "string" },
          note: { type: "string" },
        },
        required: ["name", "note"],
      };

  return {
    type: "object",
    properties: {
      title: { type: "string" },
      titleEn: { type: "string" },
      subtitle: { type: "string" },
      description: { type: "string" },
      descriptionEn: { type: "string" },
      features: {
        type: "array",
        items: { type: "string" },
      },
      items: {
        type: "array",
        items: itemSchema,
      },
    },
    required: [
      "title",
      "titleEn",
      "subtitle",
      "description",
      "descriptionEn",
      "features",
      "items",
    ],
  };
}

export const generateProductRequestSchema = z.object({
  productId: z.string().min(1).max(120).optional(),
  type: z.enum(["ebook", "digital", "bundle", "social_pack", "template", "course"]),
  title: z.string().min(2).max(180),
  description: z.string().min(4).max(1600),
  language: z.enum(["ar", "en"]),
  targetMarket: z.enum(["EG", "GULF", "WORLD"]),
  itemCount: z.number().int().min(3).max(20),
});

export const FORBIDDEN_ORDER_FIELDS = [
  "totalEGPMinor",
  "subtotalEGPMinor",
  "priceMinor",
  "priceEGPMinor",
  "priceUSDMinor",
  "discountAmountEGPMinor",
  "status",
  "paidAt",
  "downloadUrl",
  "code",
  "items",
] as const;

export const createOrderRequestSchema = z.object({
  editionSlug: z.string().regex(/^[a-z0-9-]{3,80}$/),
  customerName: z.string().trim().min(1).max(120),
  customerContact: z.string().trim().min(1).max(160),
  customerEmail: z.string().trim().max(160).optional().default(""),
  customerPhone: z.string().trim().max(40).optional().default(""),
  paymentMethod: z.enum(["instapay", "wallet", "card", "bank"]).default("instapay"),
  discountCode: z.string().trim().max(40).optional().default(""),
  receiptUrl: z.string().max(490_000).nullable().optional(),
});
