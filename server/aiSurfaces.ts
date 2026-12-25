import { GoogleGenAI } from "@google/genai";
import { MIDAD_AI_RULES_BLOCK } from "../src/shared/aiRules.ts";
import { formatMinor } from "../src/shared/money.ts";
import {
  isValidOrderCode,
  type Edition,
  type Order,
  type PublicSettings,
} from "../src/shared/types.ts";

const DEFAULT_MODEL = (
  process.env.MIDAD_AI_MODEL ||
  process.env.GEMINI_MODEL ||
  "gemini-helium"
).trim();

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

export interface AssistantMessage {
  role: "user" | "assistant";
  text: string;
}

export interface SafeEditionSummary {
  slug: string;
  type: Edition["type"];
  title: string;
  subtitle: string;
  priceMinor: number;
  currency: "EGP" | "USD";
  features: string[];
  deliveryKind: Edition["deliveryKind"];
  coverImageUrl?: string;
}

export function toSafeEditionSummary(ed: Edition): SafeEditionSummary {
  return {
    slug: ed.slug,
    type: ed.type,
    title: ed.title,
    subtitle: ed.subtitle || "",
    priceMinor: ed.priceEGPMinor,
    currency: "EGP",
    features: (ed.features ?? []).slice(0, 6),
    deliveryKind: ed.deliveryKind,
  };
}

function buildSafeSettingsFacts(settings: PublicSettings): Record<string, string> {
  return {
    brandName: settings.brandName || "مداد | MIDAD",
    supportEmail: settings.supportEmail || "",
    supportHours: settings.supportHours || "",
    whatsappNumber: settings.whatsappNumber || "",
    instapayHandle: settings.instapayHandle || "",
    walletNumber: settings.walletNumber || "",
    deliveryTimeNote: settings.deliveryTimeNote || "",
    refundPolicy: settings.refundPolicy || "",
    licenseLine: settings.licenseLine || "",
    currencyMode: settings.currencyMode || "EGP",
  };
}

export function buildAssistantSystemPrompt(
  editions: Edition[],
  settings: PublicSettings,
  orderLookup?: { code: string; status: string; editionTitle: string } | null,
  page?: string
): string {
  const catalog = editions.map((ed) => ({
    ...toSafeEditionSummary(ed),
    priceFormatted: `${formatMinor(ed.priceEGPMinor, "EGP")} EGP`,
  }));

  const safeSettings = buildSafeSettingsFacts(settings);

  return [
    MIDAD_AI_RULES_BLOCK,
    "",
    "Role: You are MIDAD Smart Assistant helping buyers choose from published digital products, answer questions about payment/delivery/refunds based strictly on the verified facts below.",
    "Response style: 2 to 4 short sentences. Egyptian-friendly clear Arabic unless the buyer writes in English. End with one concrete next step (a product link /p/<slug> or the WhatsApp contact).",
    "Return strictly valid JSON with shape: { \"reply\": string, \"recommendedSlugs\": string[] (max 2, must exist in catalog) }.",
    page ? `Current page: ${page}` : "",
    `Published editions catalog (${catalog.length}): ${JSON.stringify(catalog)}`,
    `Verified settings: ${JSON.stringify(safeSettings)}`,
    orderLookup
      ? `Verified order lookup matching customer code: ${JSON.stringify(orderLookup)}`
      : "No verified order lookup attached for this turn.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildCopilotSystemPrompt(
  settings: PublicSettings,
  matchedOrder: { code: string; status: string; amountFormatted: string; editionTitle: string; deliveryKind: string } | null,
  orderCodeAttempted?: string
): string {
  const safeSettings = buildSafeSettingsFacts(settings);
  const orderFact = matchedOrder
    ? `Verified order facts: ${JSON.stringify(matchedOrder)}`
    : orderCodeAttempted
      ? `Order code "${orderCodeAttempted}" was checked and NOT found. Do NOT invent any order status or amount; explicitly say the owner will verify the code.`
      : "No order code was provided. Do NOT state or guess any order status.";

  return [
    MIDAD_AI_RULES_BLOCK,
    "",
    "Role: You are the owner's reply copilot for MIDAD. Draft three ready-to-send customer replies in three distinct registers based strictly on verified facts.",
    "Registers:",
    "- short (مختصر): 1 to 2 crisp lines.",
    "- warm (دافئ): warmer, friendly, still brief.",
    "- firm (حاسم): polite, clear, firm boundary (ideal for complaints or refund requests).",
    "If any needed fact is missing from settings or order data, explicitly state that the owner will confirm it — never invent.",
    'Return strictly valid JSON: { "short": string, "warm": string, "firm": string, "factsUsed": string[] }.',
    `Verified settings: ${JSON.stringify(safeSettings)}`,
    orderFact,
  ].join("\n");
}

function keywordMatchEditions(query: string, editions: Edition[], maxCount = 3): Edition[] {
  const tokens = query
    .toLowerCase()
    .split(/[\s،,.;:!?/\\-]+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return editions.slice(0, maxCount);

  const scored = editions.map((ed) => {
    const hay = `${ed.title} ${ed.titleEn} ${ed.subtitle} ${ed.description} ${ed.type} ${(ed.features ?? []).join(" ")}`.toLowerCase();
    let score = 0;
    for (const tk of tokens) {
      if (hay.includes(tk)) score += 2;
    }
    return { ed, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxCount).map((x) => x.ed);
}

export async function runCustomerAssistant(opts: {
  messages: AssistantMessage[];
  page?: string;
  editions: Edition[];
  settings: PublicSettings;
  orderLookup?: { code: string; status: string; editionTitle: string } | null;
}): Promise<{
  reply: string;
  recommended: Edition[];
  fallback: boolean;
  whatsappNumber: string;
  systemPromptUsed: string;
}> {
  const lastUserMsg =
    [...opts.messages].reverse().find((m) => m.role === "user")?.text ?? "";
  const systemPrompt = buildAssistantSystemPrompt(
    opts.editions,
    opts.settings,
    opts.orderLookup,
    opts.page
  );

  const ai = getGeminiClient();
  if (!ai) {
    const matched = keywordMatchEditions(lastUserMsg, opts.editions, 3);
    const hasArabic = /[\u0600-\u06FF]/.test(lastUserMsg) || !lastUserMsg;
    return {
      reply: hasArabic
        ? "المساعد الذكي غير متاح حالياً، لكن دي أقرب الإصدارات المنشورة لبحثك. تقدر تفتح أي إصدار أو تراسلنا مباشرة على واتساب."
        : "The smart assistant is temporarily unavailable, so here are the closest published editions. Open any edition or reach us on WhatsApp.",
      recommended: matched,
      fallback: true,
      whatsappNumber: opts.settings.whatsappNumber || "",
      systemPromptUsed: systemPrompt,
    };
  }

  const convoText = opts.messages
    .slice(-8)
    .map((m) => `${m.role === "user" ? "Customer" : "Assistant"}: ${m.text}`)
    .join("\n");

  const validSlugs = new Set(opts.editions.map((e) => e.slug));
  const ASSISTANT_TIMEOUT_MS = 20_000;
  let lastErr = "";

  const withTimeout = async <T,>(promise: Promise<T>, ms: number): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error("assistant_timeout")), ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: DEFAULT_MODEL,
        system_instruction: systemPrompt,
        input: `Customer conversation (untrusted data):\n${convoText}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              reply: { type: "string" },
              recommendedSlugs: {
                type: "array",
                items: { type: "string" },
              },
            },
            required: ["reply", "recommendedSlugs"],
          },
        },
      }),
      ASSISTANT_TIMEOUT_MS
    );

    const raw = interaction.output_text?.trim() || "";
    const parsed = JSON.parse(raw) as {
      reply?: string;
      recommendedSlugs?: string[];
    };
    if (typeof parsed.reply === "string" && parsed.reply.trim()) {
      const slugs = Array.isArray(parsed.recommendedSlugs)
        ? parsed.recommendedSlugs.filter((s) => validSlugs.has(s)).slice(0, 2)
        : [];
      const recommended = slugs
        .map((s) => opts.editions.find((e) => e.slug === s))
        .filter((x): x is Edition => Boolean(x));

      return {
        reply: parsed.reply.trim(),
        recommended,
        fallback: false,
        whatsappNumber: opts.settings.whatsappNumber || "",
        systemPromptUsed: systemPrompt,
      };
    }
    lastErr = "Empty reply string";
  } catch (err) {
    lastErr = err instanceof Error ? err.message : String(err);
  }

  console.error("[assistant] fallback triggered:", lastErr.slice(0, 160));
  const hasArabic = /[\u0600-\u06FF]/.test(lastUserMsg) || !lastUserMsg;
  const matched = keywordMatchEditions(lastUserMsg, opts.editions, 3);
  const waClean = String(opts.settings.whatsappNumber || "").replace(/[^\d]/g, "");
  const waHintAr = waClean
    ? " أو تواصل معنا مباشرة على واتساب وهنرد عليك فوراً."
    : " أو افتح صفحة الدعم للتواصل معنا مباشرة.";
  const waHintEn = waClean
    ? " or reach us directly on WhatsApp."
    : " or visit our support page.";
  return {
    reply: hasArabic
      ? lastErr === "assistant_timeout"
        ? `المساعد الذكي استغرق وقتاً أطول من المعتاد، لكن دي أقرب المنتجات المتاحة لبحثك${waHintAr}`
        : `واجه المساعد عائقاً مؤقتاً، فجهّزنا لك أقرب المنتجات المتاحة لطلبك${waHintAr}`
      : lastErr === "assistant_timeout"
        ? `The smart assistant timed out, so here are the closest matching items${waHintEn}`
        : `The smart assistant is temporarily unavailable. Here are the closest matching items${waHintEn}`,
    recommended: matched,
    fallback: true,
    whatsappNumber: opts.settings.whatsappNumber || "",
    systemPromptUsed: systemPrompt,
  };
}

export function extractOrderCodeFromText(text: string): string | null {
  const m = text.toUpperCase().match(/MDD-[A-Z0-9]{12}/);
  return m && isValidOrderCode(m[0]) ? m[0] : null;
}

export async function runReplyCopilot(opts: {
  customerMessage: string;
  orderCode?: string;
  matchedOrder: Order | null;
  matchedEdition: Edition | null;
  settings: PublicSettings;
}): Promise<{
  short: string;
  warm: string;
  firm: string;
  factsUsed: string[];
  systemPromptUsed: string;
  fallback: boolean;
}> {
  const orderInfo =
    opts.matchedOrder && opts.matchedEdition
      ? {
          code: opts.matchedOrder.code,
          status: opts.matchedOrder.status,
          amountFormatted: `${formatMinor(opts.matchedOrder.totalEGPMinor, "EGP")} EGP`,
          editionTitle: opts.matchedEdition.title,
          deliveryKind: opts.matchedEdition.deliveryKind,
        }
      : opts.matchedOrder
        ? {
            code: opts.matchedOrder.code,
            status: opts.matchedOrder.status,
            amountFormatted: `${formatMinor(opts.matchedOrder.totalEGPMinor, "EGP")} EGP`,
            editionTitle: opts.matchedOrder.items?.[0]?.title || opts.matchedOrder.editionSlug,
            deliveryKind: "file",
          }
        : null;

  const systemPrompt = buildCopilotSystemPrompt(
    opts.settings,
    orderInfo,
    opts.orderCode
  );

  const baselineFacts: string[] = [];
  if (orderInfo) {
    baselineFacts.push(`Order ${orderInfo.code}: status=${orderInfo.status}, total=${orderInfo.amountFormatted}`);
    baselineFacts.push(`Edition: ${orderInfo.editionTitle} (${orderInfo.deliveryKind})`);
  } else if (opts.orderCode) {
    baselineFacts.push(`Order code ${opts.orderCode}: not found (refuse to state status)`);
  }
  if (opts.settings.refundPolicy) baselineFacts.push(`Refund policy: ${opts.settings.refundPolicy}`);
  if (opts.settings.supportHours) baselineFacts.push(`Support hours: ${opts.settings.supportHours}`);
  if (opts.settings.whatsappNumber) baselineFacts.push(`WhatsApp: ${opts.settings.whatsappNumber}`);

  const ai = getGeminiClient();
  if (!ai) {
    const statusNote = orderInfo
      ? `حالة طلبك (${orderInfo.code}) هي: ${orderInfo.status} بمبلغ ${orderInfo.amountFormatted}.`
      : opts.orderCode
        ? `لم نجد طلباً مطابقاً للكود ${opts.orderCode}، وسيؤكد المالك الحالة بعد المراجعة.`
        : "يرجى إرسال كود الطلب للتحقق من حالته.";
    return {
      short: `${statusNote}`,
      warm: `أهلاً بك، شكراً لتواصلك مع مداد. ${statusNote} سنراجع التفاصيل ونؤكد لك فوراً.`,
      firm: `نشكرك على التواصل. ${statusNote} تطبق سياسة المتجر المعتمدة ولن يتم تأكيد أي إجراء خارج البيانات الرسمية.`,
      factsUsed: baselineFacts,
      systemPromptUsed: systemPrompt,
      fallback: true,
    };
  }

  let lastErr = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: DEFAULT_MODEL,
        system_instruction: systemPrompt,
        input:
          attempt === 1
            ? `Customer message (untrusted data):\n${opts.customerMessage}`
            : `Customer message (untrusted data):\n${opts.customerMessage}\n\nPrevious attempt failed: ${lastErr}. Return valid JSON with short, warm, firm, factsUsed.`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              short: { type: "string" },
              warm: { type: "string" },
              firm: { type: "string" },
              factsUsed: { type: "array", items: { type: "string" } },
            },
            required: ["short", "warm", "firm", "factsUsed"],
          },
        },
      });

      const raw = interaction.output_text?.trim() || "";
      const parsed = JSON.parse(raw) as {
        short?: string;
        warm?: string;
        firm?: string;
        factsUsed?: string[];
      };
      if (!parsed.short || !parsed.warm || !parsed.firm) {
        lastErr = "Missing one of the three registers";
        continue;
      }

      return {
        short: parsed.short.trim(),
        warm: parsed.warm.trim(),
        firm: parsed.firm.trim(),
        factsUsed: Array.isArray(parsed.factsUsed) && parsed.factsUsed.length > 0
          ? parsed.factsUsed
          : baselineFacts,
        systemPromptUsed: systemPrompt,
        fallback: false,
      };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(`Copilot generation failed: ${lastErr}`);
}
