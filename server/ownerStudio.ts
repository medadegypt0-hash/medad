/**
 * Owner Studio (استوديو المالك) — numbers, money, content, creatives, campaigns,
 * academy scripts and a learning pass. Everything here is computed from real
 * Firestore records (orders, editions, products). Anything that cannot be
 * computed honestly is returned as null with a `missing` reason, never invented.
 *
 * Nothing in this module publishes, spends, messages a customer or changes a
 * price. Approvals only move a queue item to "approved_waiting_publisher".
 */
import type { Express, Request, Response } from "express";
import {
  getCredentialsStatus,
  getDoc,
  listCollection,
  patchDoc,
  setDoc,
} from "./firestore.ts";
import { requireOwner } from "./auth.ts";

/* ------------------------------------------------------------------ */
/* Shapes: the store's records carry more than we read here.           */
/* ------------------------------------------------------------------ */

interface OrderItemRow {
  productId?: string;
  title?: string;
  priceMinor?: number;
  qty?: number;
}

interface OrderRow {
  code?: string;
  editionSlug?: string;
  items?: OrderItemRow[];
  totalEGPMinor?: number;
  shippingEGPMinor?: number;
  governorate?: string;
  paymentMethod?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
  customerName?: string;
  customerPhone?: string;
  customerContact?: string;
  timeline?: Array<{ status?: string; at?: string; note?: string }>;
}

interface EditionRow {
  slug?: string;
  title?: string;
  priceEGPMinor?: number;
  coverImageUrl?: string;
  previewImages?: string[];
  status?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface QueueRow extends Record<string, unknown> {
  id?: string;
  status?: string;
  kind?: string;
  createdAt?: string;
}

const POSTS = "studio_posts";
const CREATIVES = "studio_creatives";
const CAMPAIGNS = "studio_campaigns";
const PROPOSALS = "studio_proposals";
const EVENTS = "studio_events";

const DELIVERY_LINE = "توصيل ٣-٥ أيام عمل لكل مصر";
const COD_LINE = "الدفع عند الاستلام";
const CLOSED_STATUSES = ["delivered", "rejected", "refunded"];

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const cairoDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function dayKey(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return cairoDay.format(d);
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function egpText(minor: number): string {
  const value = minor / 100;
  const rendered = Number.isInteger(value)
    ? value.toLocaleString("en-US")
    : value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${rendered} ج.م`;
}

function siteUrl(): string {
  const raw = (process.env.APP_URL || process.env.SITE_URL || "").trim();
  if (raw) return raw.replace(/\/+$/, "");
  return "https://medad-5xq1.onrender.com";
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Raises an event the owner's notification bell (and any watcher) can pick up.
 * A failing event write must never break the store write that triggered it.
 */
export async function recordStudioEvent(
  type: string,
  title: string,
  meta: Record<string, unknown> = {}
): Promise<void> {
  try {
    if (getCredentialsStatus() === "missing") return;
    const id = newId("ev");
    await setDoc(EVENTS, id, {
      id,
      type,
      title,
      at: new Date().toISOString(),
      read: false,
      ...meta,
    });
  } catch {
    /* notifications are best effort */
  }
}

function statusCount(orders: OrderRow[], status: string): number {
  return orders.filter((o) => str(o.status) === status).length;
}

function sumMinor(orders: OrderRow[], pick: (o: OrderRow) => number | null): number {
  return orders.reduce((total, o) => total + (pick(o) ?? 0), 0);
}

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */

const ORDER_CAP = 100;

async function loadStore(): Promise<{
  orders: OrderRow[];
  editions: EditionRow[];
  truncated: boolean;
}> {
  const [orders, editions] = await Promise.all([
    listCollection<OrderRow>("orders", ORDER_CAP),
    listCollection<EditionRow>("editions", 100),
  ]);
  return { orders, editions, truncated: orders.length >= ORDER_CAP };
}

function publishedEditions(editions: EditionRow[]): EditionRow[] {
  return editions
    .filter((e) => str(e.status) === "published" && str(e.slug))
    .sort((a, b) => str(a.title).localeCompare(str(b.title), "ar"));
}

function orderValue(o: OrderRow): number {
  return num(o.totalEGPMinor) ?? 0;
}

/* ------------------------------------------------------------------ */
/* 1. الأرقام — numbers                                               */
/* ------------------------------------------------------------------ */

function buildNumbers(
  orders: OrderRow[],
  editions: EditionRow[],
  truncated: boolean,
  visits: { today: number; week: number; days: number }
) {
  const today = dayKey(new Date().toISOString());
  const weekDays = new Set<string>();
  for (let i = 0; i < 7; i += 1) {
    const key = dayKey(addDays(new Date(), -i).toISOString());
    if (key) weekDays.add(key);
  }

  const todayOrders = orders.filter((o) => dayKey(o.createdAt) === today);
  const weekOrders = orders.filter((o) => {
    const key = dayKey(o.createdAt);
    return key !== null && weekDays.has(key);
  });

  const live = (list: OrderRow[]) => list.filter((o) => !["rejected", "refunded"].includes(str(o.status)));

  const todayLive = live(todayOrders);
  const weekLive = live(weekOrders);

  const delivered = orders.filter((o) => str(o.status) === "delivered");
  const closed = orders.filter((o) => CLOSED_STATUSES.includes(str(o.status)));
  const deliveryRate =
    closed.length > 0 ? Math.round((delivered.length / closed.length) * 1000) / 10 : null;

  const soldByProduct = new Map<string, { title: string; qty: number; valueMinor: number }>();
  for (const o of weekLive) {
    for (const item of o.items ?? []) {
      const key = str(item.productId) || str(item.title);
      if (!key) continue;
      const current = soldByProduct.get(key) ?? {
        title: str(item.title) || key,
        qty: 0,
        valueMinor: 0,
      };
      current.qty += num(item.qty) ?? 1;
      current.valueMinor += (num(item.priceMinor) ?? 0) * (num(item.qty) ?? 1);
      soldByProduct.set(key, current);
    }
  }
  const bestSellers = [...soldByProduct.entries()]
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 6);

  const everSold = new Set<string>();
  for (const o of live(orders)) {
    for (const item of o.items ?? []) {
      if (str(item.productId)) everSold.add(str(item.productId));
      if (str(item.title)) everSold.add(str(item.title));
    }
  }
  const noSales = publishedEditions(editions)
    .filter((e) => !everSold.has(str(e.slug)) && !everSold.has(str(e.title)))
    .map((e) => ({
      slug: str(e.slug),
      title: str(e.title),
      priceMinor: num(e.priceEGPMinor),
      imageUrl: str(e.coverImageUrl),
    }));

  const needsCall = orders
    .filter((o) => ["pending_review", "awaiting_transfer"].includes(str(o.status)))
    .sort((a, b) => str(a.createdAt).localeCompare(str(b.createdAt)))
    .map((o) => ({
      code: str(o.code),
      customerName: str(o.customerName),
      phone: str(o.customerPhone) || str(o.customerContact),
      governorate: str(o.governorate),
      valueMinor: orderValue(o),
      createdAt: str(o.createdAt),
      status: str(o.status),
      productTitle: str(o.items?.[0]?.title),
    }));

  const cancelled = orders
    .filter((o) => str(o.status) === "rejected")
    .sort((a, b) => str(b.createdAt).localeCompare(str(a.createdAt)))
    .map((o) => ({
      code: str(o.code),
      customerName: str(o.customerName),
      governorate: str(o.governorate),
      valueMinor: orderValue(o),
      createdAt: str(o.createdAt),
      reason: str(o.timeline?.[o.timeline.length - 1]?.note),
    }));

  const refused = orders
    .filter((o) => str(o.status) === "refunded")
    .map((o) => ({
      code: str(o.code),
      customerName: str(o.customerName),
      governorate: str(o.governorate),
      valueMinor: orderValue(o),
      createdAt: str(o.createdAt),
    }));

  return {
    generatedAt: new Date().toISOString(),
    ordersLoaded: orders.length,
    truncated,
    today: {
      orders: todayOrders.length,
      valueMinor: todayLive.reduce((t, o) => t + orderValue(o), 0),
      delivered: statusCount(todayOrders, "delivered"),
      rejected: statusCount(todayOrders, "rejected"),
    },
    week: {
      days: 7,
      orders: weekOrders.length,
      valueMinor: weekLive.reduce((t, o) => t + orderValue(o), 0),
      delivered: statusCount(weekOrders, "delivered"),
      rejected: statusCount(weekOrders, "rejected"),
    },
    aov:
      weekLive.length > 0
        ? {
            valueMinor: Math.round(
              weekLive.reduce((t, o) => t + orderValue(o), 0) / weekLive.length
            ),
            basis: weekLive.length,
          }
        : null,
    deliveryRate: {
      pct: deliveryRate,
      delivered: delivered.length,
      closed: closed.length,
      missing: deliveryRate === null ? "مفيش أوردر مقفول (اتسلّم أو اترفض أو اترجع) لحد الآن" : null,
    },
    visitors: {
      value: visits.today,
      week: visits.week,
      days: visits.days,
      note: "زيارات محسوبة من المتجر نفسه (كل زيارة بتحمّل الصفحة الرئيسية مرة)",
      missing: null,
    },
    bestSellers,
    noSales,
    needsCall,
    cancelled,
    refused,
  };
}

/* ------------------------------------------------------------------ */
/* 2. الفلوس — money                                                  */
/* ------------------------------------------------------------------ */

function buildMoney(orders: OrderRow[], costs: Map<string, number>) {
  const byStatus = (statuses: string[]) => orders.filter((o) => statuses.includes(str(o.status)));
  const delivered = byStatus(["delivered"]);
  const withCourier = byStatus(["paid"]);
  const notShipped = byStatus(["pending_review", "awaiting_transfer"]);
  const refunded = byStatus(["refunded"]);

  const collectedMinor = sumMinor(delivered, orderValue);
  const withCourierMinor = sumMinor(withCourier, orderValue);
  const expectedMinor = sumMinor(notShipped, orderValue);
  const shippingOnDeliveredMinor = sumMinor(delivered, (o) => num(o.shippingEGPMinor));
  const shippingOnTransitMinor = sumMinor(withCourier, (o) => num(o.shippingEGPMinor));
  const returnsMinor = sumMinor(refunded, orderValue);

  const deliveredCount = delivered.length;
  const courierCount = withCourier.length;

  // Supplier cost only counts orders that actually left the store (delivered or shipped).
  const soldOrders = [...delivered, ...withCourier];
  let knownCost = 0;
  let unknownUnits = 0;
  let knownUnits = 0;
  for (const order of soldOrders) {
    for (const item of order.items ?? []) {
      const qty = num(item.qty) ?? 1;
      const key = str(item.productId) || str(item.title);
      const unit = costs.get(key) ?? costs.get(str(item.title));
      if (typeof unit === "number") {
        knownCost += unit * qty;
        knownUnits += qty;
      } else {
        unknownUnits += qty;
      }
    }
  }
  const supplier =
    unknownUnits === 0
      ? { valueMinor: knownCost, units: knownUnits, missing: null }
      : {
          valueMinor: null,
          units: knownUnits,
          missing:
            knownUnits === 0
              ? "مفيش سعر شراء مسجّل لأي منتج اتباع — اكتبه من كارت تكلفة المورد تحت"
              : `ناقص سعر شراء ${unknownUnits} قطعة من ${knownUnits + unknownUnits} اتباعت`,
        };
  const netProfit =
    supplier.valueMinor === null
      ? {
          valueMinor: null,
          missing: "الربح الصافي بيتحسب لما كل قطعة اتباعت يبقى لها سعر شراء",
        }
      : {
          valueMinor: Math.max(0, collectedMinor - returnsMinor - supplier.valueMinor),
          missing: null,
          formula: "المحصّل − المرتجعات − تكلفة المورد (الشحن بيتحصّل من العميل للمندوب فمش داخل)",
        };

  return {
    generatedAt: new Date().toISOString(),
    ordersLoaded: orders.length,
    collected: { valueMinor: collectedMinor, orders: deliveredCount },
    withCourier: { valueMinor: withCourierMinor, orders: courierCount },
    expected: { valueMinor: expectedMinor, orders: notShipped.length },
    shippingCharged: {
      valueMinor: shippingOnDeliveredMinor + shippingOnTransitMinor,
      note: "الشحن بيتحصّل من العميل للمندوب — مش إيراد للمتجر ومش تكلفة عليه",
    },
    returns: { valueMinor: returnsMinor, orders: refunded.length },
    afterReturns: {
      valueMinor: Math.max(0, collectedMinor - returnsMinor),
      note: "المحصّل بعد خصم المرتجعات، وقبل تكلفة شراء المنتج",
    },
    supplierCost: supplier,
    netProfit,
    payout: {
      valueMinor: null,
      missing: "مفيش مواعيد تسوية مسجّلة مع المندوب — الرقم اللي عنده هو اللي فوق، والتحويل لسه مش مسجّل",
    },
  };
}

/* ------------------------------------------------------------------ */
/* 3. المحتوى — content queue                                         */
/* ------------------------------------------------------------------ */

function tagForTitle(title: string): string[] {
  const tags = ["#مداد", "#الدفع_عند_الاستلام", "#توصيل_لكل_مصر"];
  if (/قميص|قمصان/.test(title)) tags.push("#قمصان_نوم");
  if (/بيجام/.test(title)) tags.push("#بيجامات");
  if (/رجالي|أطقم رجالي|طقم رجالي/.test(title)) tags.push("#أطقم_رجالية");
  if (/فستان/.test(title)) tags.push("#فساتين_بيت");
  if (/بيج\s*سايز|مقاس/.test(title)) tags.push("#بيج_سايز");
  return tags;
}

const CTAS = [
  "اطلبه النهارده من مداد",
  "شوف الصور والمقاسات على صفحة المنتج",
  "اضغط على اللينك واطلب مقاسك",
  "اطلبه والدفع عند الاستلام",
];

function captionFor(edition: EditionRow, dayIndex: number): string {
  const title = str(edition.title);
  const price = num(edition.priceEGPMinor);
  const priceLine = price !== null ? `بـ ${egpText(price)}` : "بسعر واضح على صفحة المنتج";
  const link = `${siteUrl()}/p/${str(edition.slug)}`;
  return [
    title,
    `${priceLine} — ${COD_LINE}.`,
    `${DELIVERY_LINE}.`,
    "",
    `${CTAS[dayIndex % CTAS.length]}: ${link}`,
  ].join("\n");
}

function buildWeekPlan(editions: EditionRow[], days: number) {
  const usable = publishedEditions(editions).filter((e) => str(e.coverImageUrl));
  if (usable.length === 0) return { posts: [], missing: "مفيش منتجات منشورة بصورة على المتجر" };
  const posts: Array<Record<string, unknown>> = [];
  for (let i = 0; i < days; i += 1) {
    const edition = usable[i % usable.length];
    const day = dayKey(addDays(new Date(), i).toISOString()) ?? "";
    posts.push({
      id: newId("post"),
      kind: "post",
      day,
      productSlug: str(edition.slug),
      productTitle: str(edition.title),
      imageUrl: str(edition.coverImageUrl),
      priceMinor: num(edition.priceEGPMinor),
      caption: captionFor(edition, i),
      hashtags: tagForTitle(str(edition.title)),
      cta: CTAS[i % CTAS.length],
      status: "pending_approval",
      createdAt: new Date().toISOString(),
    });
  }
  return { posts, missing: null };
}

function buildCreatives(edition: EditionRow) {
  const image = str(edition.coverImageUrl) || str(edition.previewImages?.[0]);
  if (!image) {
    return {
      creatives: [],
      missing: "المنتج ده ملوش صورة على المتجر — محتاج صورة حقيقية من المصنع قبل ما نعمل إعلان",
    };
  }
  const price = num(edition.priceEGPMinor);
  const priceLine = price !== null ? egpText(price) : "";
  const headline = str(edition.title).split("-")[0].trim() || str(edition.title);
  const base = {
    productSlug: str(edition.slug),
    productTitle: str(edition.title),
    imageUrl: image,
    headline,
    priceLine,
    codLine: COD_LINE,
    deliveryLine: DELIVERY_LINE,
    caption: captionFor(edition, 0),
    hashtags: tagForTitle(str(edition.title)),
    cta: "اطلبه من مداد",
    status: "pending_approval",
    createdAt: new Date().toISOString(),
  };
  return {
    creatives: [
      { id: newId("cr_feed"), kind: "creative_feed", ratio: "1:1", ...base },
      { id: newId("cr_story"), kind: "creative_story", ratio: "9:16", ...base },
    ],
    missing: null,
  };
}

/* ------------------------------------------------------------------ */
/* 4. الأكاديمية — ready Arabic scripts                               */
/* ------------------------------------------------------------------ */

const ACADEMY: Array<{ id: string; group: string; title: string; body: string }> = [
  {
    id: "reply-ask-price",
    group: "رد على عميل",
    title: "عميل بيسأل عن السعر",
    body:
      "أهلاً بيك في مداد 🌿\nالمنتج «[اسم المنتج]» سعره [السعر] ج.م، والدفع عند الاستلام.\nالتوصيل ٣-٥ أيام عمل لكل محافظات مصر، والشحن بيتحدد حسب المحافظة وقت الطلب.\nتحب أبعتلك صور إضافية أو المقاسات المتاحة؟",
  },
  {
    id: "reply-ask-size",
    group: "رد على عميل",
    title: "عميل بيسأل عن المقاس",
    body:
      "أهلاً بيك 🌿\nالمقاسات المتاحة على صفحة المنتج مكتوبة بالتفصيل.\nقوللي طولك ووزنك وأنا أرشحلك المقاس الأنسب، ولو مش مقتنع بالمقاس بعد الاستلام كلّمنا ونساعدك في الاستبدال.",
  },
  {
    id: "reply-not-available",
    group: "رد على عميل",
    title: "منتج مش متوفر",
    body:
      "شكراً إنك سألت 🌿\nالمنتج «[اسم المنتج]» خلص من عندنا حاليًا.\nأقدر أبلّغك أول ما يرجع، أو أرشحلك [اسم بديل] بنفس الاستخدام والسعر. تحب أنهي؟",
  },
  {
    id: "confirm-call",
    group: "تأكيد أوردر بالتليفون",
    title: "سكريبت تأكيد الأوردر",
    body:
      "السلام عليكم، أنا [الاسم] من مداد.\nحضرتك طلبت «[اسم المنتج]» بمقاس [المقاس]، الإجمالي [المبلغ] ج.م والدفع عند الاستلام.\nالعنوان اللي عندي: [المحافظة] — [العنوان]. صح؟\nالطلب هيوصلك في ٣-٥ أيام عمل. لو محتاج تغيّر المقاس أو العنوان قوللي دلوقتي.",
  },
  {
    id: "confirm-call-no-answer",
    group: "تأكيد أوردر بالتليفون",
    title: "مردش على المكالمة",
    body:
      "أهلاً [الاسم]، أنا [الاسم] من مداد.\nكلّمتك بخصوص طلبك «[اسم المنتج]» رقم [كود الطلب].\nمحتاج تأكيد المقاس والعنوان قبل الشحن، فلو سمحت كلّمني على الرقم ده أو رد على الواتساب. الطلب محجوز لحد [التاريخ].",
  },
  {
    id: "ad-short",
    group: "إعلان",
    title: "إعلان قصير للسوشيال",
    body:
      "[اسم المنتج] — [السعر] ج.م.\nقماش مريح ولازمات ناعمة، وللبيت وللخروج السريع.\nالدفع عند الاستلام، والتوصيل ٣-٥ أيام عمل لكل مصر.\nاطلبه من مداد 👇\n[لينك المنتج]",
  },
  {
    id: "offer",
    group: "عرض",
    title: "عرض على منتجين",
    body:
      "عرض مداد 🌿\nاطلب [المنتج أ] و[المنتج ب] مع بعض بسعر [السعر] ج.م بدل [السعر القديم].\nالعرض ساري لحد [التاريخ]، والدفع عند الاستلام.\nاطلبه من هنا: [لينك]",
  },
  {
    id: "offer-free-shipping",
    group: "عرض",
    title: "عرض شحن",
    body:
      "شحن مجاني على أوردرات فوق [المبلغ] ج.م 🚚\nاختار من [القسم] والدفع عند الاستلام.\nالعرض لحد [التاريخ].\nاطلب من مداد: [لينك المتجر]",
  },
  {
    id: "delay-apology",
    group: "اعتذار عن تأخير",
    title: "الطلب اتأخر",
    body:
      "أهلاً [الاسم]، أنا [الاسم] من مداد.\nبنعتذر إن طلبك رقم [كود الطلب] اتأخر عن الميعاد.\nالمندوب هيوصلك [اليوم/التاريخ]، ولو مش مناسب قوللي وأنا أظبطه معاك.\nشكراً لصبرك 🌿",
  },
  {
    id: "return-polite-no",
    group: "رفض استرجاع بأدب",
    title: "طلب استرجاع بره المدة",
    body:
      "أهلاً [الاسم]، شكراً إنك كلّمتنا 🌿\nالاسترجاع عندنا خلال [عدد] أيام من الاستلام، وطلبك وصل بتاريخ [التاريخ]، فمعلش بره المدة المسموح بها.\nاللي أقدر أعمله: [حل بديل — استبدال مقاس / خصم على الطلب الجاي]. تحب نعمل كده؟",
  },
  {
    id: "return-damaged",
    group: "رفض استرجاع بأدب",
    title: "منتج وصل بايظ",
    body:
      "أهلاً [الاسم]، آسفين إن المنتج وصلك كده 🌿\nابعتلي صورة للمنتج والتغليف، وأنا هظبط الاستبدال مع المورد على حسابنا.\nمش هتحتاج تدفع أي حاجة زيادة، وهنعتبرك أولوية في الشحن.",
  },
  {
    id: "bulk-inquiry",
    group: "رد على عميل",
    title: "استفسار طلبات جملة",
    body:
      "أهلاً بيك 🌿\nبنوفر طلبات بالجملة للمحلات والفنادق والمناسبات.\nابعتلي: الكمية، المقاسات، والميعاد اللي محتاجه، وأنا أرد عليك بالسعر وموعد التسليم قبل الشحن.",
  },
];

/* ------------------------------------------------------------------ */
/* 5. حلقة التعلّم — proposals only                                   */
/* ------------------------------------------------------------------ */

function buildLearning(orders: OrderRow[], editions: EditionRow[]) {
  const real = orders.filter((o) => !/test/i.test(str(o.customerName)) && !/TEST/i.test(str(o.code)));
  const closed = orders.filter((o) => CLOSED_STATUSES.includes(str(o.status)));
  const delivered = orders.filter((o) => str(o.status) === "delivered");
  const rejected = orders.filter((o) => str(o.status) === "rejected");
  const deliveryRate = closed.length > 0 ? delivered.length / closed.length : null;

  const byGovernorate = new Map<string, { total: number; rejected: number }>();
  for (const o of orders) {
    const gov = str(o.governorate) || "غير محدد";
    const entry = byGovernorate.get(gov) ?? { total: 0, rejected: 0 };
    entry.total += 1;
    if (str(o.status) === "rejected") entry.rejected += 1;
    byGovernorate.set(gov, entry);
  }
  const worstGovernorate = [...byGovernorate.entries()]
    .filter(([, v]) => v.total >= 2 && v.rejected > 0)
    .sort((a, b) => b[1].rejected / b[1].total - a[1].rejected / a[1].total)[0];

  const soldCount = new Map<string, number>();
  for (const o of orders.filter((x) => !["rejected", "refunded"].includes(str(x.status)))) {
    for (const item of o.items ?? []) {
      const key = str(item.productId) || str(item.title);
      if (key) soldCount.set(key, (soldCount.get(key) ?? 0) + (num(item.qty) ?? 1));
    }
  }
  const topSold = [...soldCount.entries()].sort((a, b) => b[1] - a[1])[0];
  const published = publishedEditions(editions);
  const unsold = published.filter((e) => !soldCount.has(str(e.slug)) && !soldCount.has(str(e.title)));

  const proposals: Array<Record<string, unknown>> = [];

  if (real.length < 20) {
    proposals.push({
      id: "data-thin",
      kind: "data",
      title: "البيانات لسه قليلة — أي مقترح هنا مبدئي",
      why: `عدد الأوردرات الحقيقية (مش تجريبية) ${real.length}، والمقفولة ${closed.length}. أقل من ٢٠ أوردر مش كفاية لحكم على منتج أو محافظة.`,
      evidence: [`orders=${orders.length}`, `closed=${closed.length}`],
      confidence: "low",
      action: "نصيحة فقط — مش هينفّذ حاجة",
    });
  }

  if (topSold) {
    proposals.push({
      id: "push-top",
      kind: "push",
      title: `زَوِّد ظهور «${topSold[0]}»`,
      why: `أكتر منتج مبيعًا بـ ${topSold[1]} قطعة. الزيادة هنا بتضرب في حاجة الناس بتشتريها فعلاً.`,
      evidence: [`sold=${topSold[1]}`],
      confidence: topSold[1] >= 3 ? "medium" : "low",
      action: "نصيحة فقط — التنفيذ قرارك",
    });
  }

  if (unsold.length > 0) {
    proposals.push({
      id: "review-unsold",
      kind: "drop",
      title: `${unsold.length} منتج منشور من غير أي أوردر`,
      why: "المنتجات دي ظاهرة في المتجر ومحدش طلبها. يا إما السعر/الصورة مش واضحين، يا إما مش مطلوبين.",
      evidence: unsold.slice(0, 8).map((e) => `${str(e.slug)} — ${egpText(num(e.priceEGPMinor) ?? 0)}`),
      confidence: real.length >= 20 ? "medium" : "low",
      action: "نصيحة فقط — مش هيتم إخفاء أي منتج تلقائيًا",
    });
  }

  if (worstGovernorate) {
    const [gov, stats] = worstGovernorate;
    proposals.push({
      id: "governorate",
      kind: "delivery",
      title: `محافظة ${gov} فيها أعلى نسبة رفض (${stats.rejected} من ${stats.total})`,
      why: "الرفض في محافظة معينة غالبًا سببه المندوب أو ميعاد التسليم. يستاهل تتأكد قبل ما تصرف عليها إعلان.",
      evidence: [`${gov}: ${stats.rejected}/${stats.total}`],
      confidence: stats.total >= 5 ? "medium" : "low",
      action: "نصيحة فقط",
    });
  }

  if (deliveryRate !== null) {
    proposals.push({
      id: "delivery-rate",
      kind: "delivery",
      title: `نسبة التسليم ${Math.round(deliveryRate * 1000) / 10}% على ${closed.length} أوردر مقفول`,
      why:
        deliveryRate < 0.7
          ? "النسبة تحت ٧٠٪ — أي إعلان بميزانية هيتحوّل لأوردرات مرفوضة. التأكيد بالتليفون قبل الشحن أرخص من الإعلان."
          : "النسبة معقولة، فالتوسع في الإعلان أقل خطورة.",
      evidence: [`delivered=${delivered.length}`, `rejected=${rejected.length}`, `closed=${closed.length}`],
      confidence: closed.length >= 10 ? "medium" : "low",
      action: "نصيحة فقط",
    });
  }

  proposals.push({
    id: "supplier-cost-missing",
    kind: "data",
    title: "تكلفة المورد مش مسجّلة — الربح الصافي مش محسوب",
    why: "من غير سعر شراء لكل منتج، أي قرار سعر أو إعلان بيمشي على العمياني.",
    evidence: ["supplierCost = null"],
    confidence: "high",
    action: "محتاج منك: سعر الشراء لكل منتج",
  });

  proposals.push({
    id: "sizes-missing",
    kind: "data",
    title: "مفيش تتبّع مقاسات أو مخزون",
    why: "«أي مقاس بيخلص» مش موجود في البيانات، فمش أقدر أقولك مقاس معيّن ناقص.",
    evidence: ["sizes field = absent"],
    confidence: "high",
    action: "محتاج منك: مخزون المقاسات من المورد",
  });

  return {
    generatedAt: new Date().toISOString(),
    ordersLoaded: orders.length,
    realOrders: real.length,
    proposals,
    never: "المقترحات دي نصايح — الاستوديو مش بيغيّر سعر ولا بيوقف منتج ولا بيبعت رسالة.",
  };
}

/* ------------------------------------------------------------------ */
/* 6. Economics for a Meta campaign                                   */
/* ------------------------------------------------------------------ */

function campaignEconomics(orders: OrderRow[], budgetMinor: number) {
  const closed = orders.filter((o) => CLOSED_STATUSES.includes(str(o.status)));
  const delivered = orders.filter((o) => str(o.status) === "delivered");
  const deliveryRate = closed.length > 0 ? delivered.length / closed.length : null;
  const paid = orders.filter((o) => !["rejected", "refunded"].includes(str(o.status)));
  const aovMinor =
    paid.length > 0
      ? Math.round(paid.reduce((t, o) => t + orderValue(o), 0) / paid.length)
      : null;

  const blockers: string[] = [];
  if (!process.env.META_AD_ACCOUNT_ID) blockers.push("مفيش حساب إعلانات ميتا مربوط بالاستوديو");
  if (!process.env.META_PAYMENT_METHOD_ID) blockers.push("مفيش وسيلة دفع مسجّلة لحساب الإعلانات");
  if (deliveryRate === null) blockers.push("مفيش أوردر مقفول كفاية لحساب نسبة التسليم");
  else if (deliveryRate < 0.5) blockers.push(`نسبة التسليم ${Math.round(deliveryRate * 1000) / 10}% — أقل من نص الأوردرات بتتسلّم`);
  if (aovMinor === null) blockers.push("مفيش أوردر ناجح لحساب متوسط قيمة الأوردر");

  return {
    budgetMinor,
    deliveryRate: deliveryRate === null ? null : Math.round(deliveryRate * 1000) / 10,
    aovMinor,
    breakEvenCostPerOrder: {
      valueMinor: null,
      missing: "محتاج تكلفة المورد لكل منتج — من غيرها مفيش نقطة تعادل حقيقية",
    },
    supportsBudget: deliveryRate !== null && deliveryRate >= 0.5 && aovMinor !== null,
    blockers,
    note:
      deliveryRate === null
        ? "الأرقام الحالية مش كفاية تدعم ميزانية إعلان — محتاج أوردرات مقفولة الأول."
        : null,
  };
}

/* ------------------------------------------------------------------ */
/* Routes                                                             */
/* ------------------------------------------------------------------ */

function ensureCredentials(res: Response): boolean {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return false;
  }
  return true;
}

async function listQueue(collection: string): Promise<QueueRow[]> {
  const rows = await listCollection<QueueRow>(collection, 100);
  return rows.sort((a, b) => str(b.createdAt).localeCompare(str(a.createdAt)));
}

/* ------------------------------------------------------------------ */
/* AMUN bridge: MIDAD never makes a product, it asks AMUN to make one  */
/* ------------------------------------------------------------------ */

export async function requestProductFromAmun(payload: {
  topic: string;
  problem?: string;
}): Promise<{
  queued: boolean;
  forwarded: boolean;
  requestId: string;
  briefId?: string;
  duplicate?: boolean;
  message: string;
}> {
  const requestId = newId("amun_req");
  const topic = String(payload.topic ?? "").trim().slice(0, 400);
  const problem = String(payload.problem ?? "").trim().slice(0, 900);
  const record: Record<string, unknown> = {
    id: requestId,
    status: "queued",
    topic,
    problem,
    createdAt: new Date().toISOString(),
  };
  if (getCredentialsStatus() !== "missing") {
    try {
      await setDoc("amun_requests", requestId, record);
    } catch {
      /* the request record is best effort */
    }
  }
  const base = (process.env.AMUN_API_URL ?? "").trim();
  // AMUN_API_KEY is the documented name; the shared key may already live on this
  // service under AMUN_PUBLISH_KEY / AMUN_FACTORY_KEY, so accept those as fallbacks.
  const key = (
    process.env.AMUN_API_KEY ||
    process.env.AMUN_PUBLISH_KEY ||
    process.env.AMUN_FACTORY_KEY ||
    ""
  ).trim();
  if (!base) {
    return {
      queued: true,
      forwarded: false,
      requestId,
      message:
        "الطلب اتسجل في مداد. التوليد مسؤولية آمون، وربط آمون لسه محتاج AMUN_API_URL و AMUN_API_KEY على السيرفر.",
    };
  }
  // AMUN's factory contract: topic is required (3+ chars), problem carries the brief.
  // briefId is derived from topic, so the same topic returns the same product.
  const requestBody: Record<string, unknown> = { topic };
  if (problem) requestBody.problem = problem;
  try {
    const res = await fetch(`${base.replace(/\/+$/, "")}/api/factory/engine/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { "x-amun-key": key } : {}),
      },
      body: JSON.stringify(requestBody),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok && data.ok === true) {
      const briefId = typeof data.briefId === "string" ? data.briefId : undefined;
      const duplicate = data.duplicate === true;
      if (getCredentialsStatus() !== "missing") {
        try {
          await patchDoc("amun_requests", requestId, {
            status: duplicate ? "duplicate_in_amun" : "sent_to_amun",
            ...(briefId ? { briefId } : {}),
          });
        } catch {
          /* ignore */
        }
      }
      return {
        queued: false,
        forwarded: true,
        requestId,
        ...(briefId ? { briefId } : {}),
        duplicate,
        message: duplicate
          ? `آمون عنده منتج بنفس الموضوع بالفعل (briefId: ${briefId ?? "—"}) — رجّع الموجود بدل ما يتصنع تاني.`
          : `آمون استلم الطلب وبدأ يصنع المنتج (briefId: ${briefId ?? "—"}).`,
      };
    }
    const code = String(data.error ?? data.code ?? "");
    const reasons: Record<string, string> = {
      BAD_KEY: "المفتاح مرفوض من آمون (BAD_KEY) — راجع AMUN_API_KEY هنا وAMUN_PUBLISH_KEY عند آمون.",
      KEY_NOT_CONFIGURED: "آمون مش حاطط المفتاح عنده (KEY_NOT_CONFIGURED).",
      BAD_TOPIC: "آمون رفض الموضوع (BAD_TOPIC) — لازم ٣ حروف على الأقل.",
      BAD_BRIEF: "آمون رفض الوصف (BAD_BRIEF).",
    };
    return {
      queued: true,
      forwarded: false,
      requestId,
      message:
        reasons[code] ??
        `آمون رد بـ ${res.status}${code ? ` (${code})` : ""} — الطلب محفوظ في مداد ومحتاج مراجعة.`,
    };
  } catch {
    return {
      queued: true,
      forwarded: false,
      requestId,
      message: "آمون مش متاح دلوقتي. الطلب محفوظ في مداد ومستني آمون يرجع.",
    };
  }
}

const VISITS = "visits";

async function readVisits(): Promise<{ today: number; week: number; days: number }> {
  const today = dayKey(new Date().toISOString()) ?? "";
  const wanted: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    const key = dayKey(addDays(new Date(), -i).toISOString());
    if (key) wanted.push(key);
  }
  const rows = await listCollection<{ count?: number }>(VISITS, 100);
  const byDay = new Map<string, number>();
  for (const row of rows) {
    const id = str((row as Record<string, unknown>).id) || str((row as Record<string, unknown>).day);
    if (id) byDay.set(id, num((row as Record<string, unknown>).count) ?? 0);
  }
  let week = 0;
  for (const day of wanted) week += byDay.get(day) ?? 0;
  return { today: byDay.get(today) ?? 0, week, days: wanted.length };
}

const COSTS = "product_costs";

async function readCosts(): Promise<Map<string, number>> {
  const rows = await listCollection<{ productId?: string; costMinor?: number }>(COSTS, 100);
  const map = new Map<string, number>();
  for (const row of rows) {
    const rec = row as Record<string, unknown>;
    const id = str(rec.productId) || str(rec.id);
    const cost = num(rec.costMinor);
    if (id && typeof cost === "number") map.set(id, cost);
  }
  return map;
}

export function mountOwnerStudio(app: Express): void {
  /* ---- public visit counter (real page loads, no tracking pixels) ---- */
  app.post("/api/track/visit", async (_req: Request, res: Response) => {
    if (getCredentialsStatus() === "missing") {
      res.json({ ok: false });
      return;
    }
    try {
      const day = dayKey(new Date().toISOString()) ?? "";
      if (!day) {
        res.json({ ok: false });
        return;
      }
      const existing = await getDoc<{ count?: number }>(VISITS, day).catch(() => null);
      const count = (num(existing?.count) ?? 0) + 1;
      await setDoc(VISITS, day, { id: day, day, count, updatedAt: new Date().toISOString() });
      res.json({ ok: true });
    } catch {
      res.json({ ok: false });
    }
  });

  /* ---- numbers ---- */
  app.get("/api/owner/numbers", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const { orders, editions, truncated } = await loadStore();
      const visits = await readVisits().catch(() => ({ today: 0, week: 0, days: 7 }));
      res.json(buildNumbers(orders, editions, truncated, visits));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- money ---- */
  app.get("/api/owner/money", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const { orders } = await loadStore();
      const costs = await readCosts().catch(() => new Map<string, number>());
      res.json(buildMoney(orders, costs));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- queue: read ---- */
  app.get("/api/owner/queue", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const [posts, creatives, campaigns] = await Promise.all([
        listQueue(POSTS),
        listQueue(CREATIVES),
        listQueue(CAMPAIGNS),
      ]);
      res.json({ posts, creatives, campaigns });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- content: a week of posts ---- */
  app.post("/api/owner/content/generate", requireOwner, async (req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const days = Math.min(Math.max(Number((req.body ?? {}).days) || 7, 1), 14);
      const { editions } = await loadStore();
      const plan = buildWeekPlan(editions, days);
      if (plan.missing) {
        res.status(409).json({ error: plan.missing });
        return;
      }
      await Promise.all(plan.posts.map((post) => setDoc(POSTS, String(post.id), post)));
      await recordStudioEvent("content", `${plan.posts.length} بوستات جديدة مستنية موافقتك`, {
        count: plan.posts.length,
        kind: "post",
      });
      res.json({ created: plan.posts.length, posts: plan.posts });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- creatives for one product ---- */
  app.post("/api/owner/creatives/generate", requireOwner, async (req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const slug = String((req.body ?? {}).productSlug || "").trim();
      if (!slug) {
        res.status(400).json({ error: "اختار منتج الأول" });
        return;
      }
      const edition = await getDoc<EditionRow>("editions", slug);
      if (!edition) {
        res.status(404).json({ error: "المنتج مش موجود" });
        return;
      }
      const built = buildCreatives(edition);
      if (built.missing) {
        res.status(409).json({ error: built.missing });
        return;
      }
      await Promise.all(built.creatives.map((c) => setDoc(CREATIVES, String(c.id), c)));
      await recordStudioEvent("creative", `كرييتف جديد لـ «${str(edition.title)}» مستني موافقتك`, {
        kind: "creative",
        productSlug: slug,
      });
      res.json({ created: built.creatives.length, creatives: built.creatives });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- campaign draft ---- */
  app.post("/api/owner/campaign/draft", requireOwner, async (req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const slug = String(body.productSlug || "").trim();
      const budgetEGP = Number(body.dailyBudgetEGP);
      if (!slug) {
        res.status(400).json({ error: "اختار منتج الأول" });
        return;
      }
      if (!Number.isFinite(budgetEGP) || budgetEGP <= 0 || budgetEGP > 5000) {
        res.status(400).json({ error: "حدد ميزانية يومية بالجنيه (١ إلى ٥٠٠٠)" });
        return;
      }
      const edition = await getDoc<EditionRow>("editions", slug);
      if (!edition) {
        res.status(404).json({ error: "المنتج مش موجود" });
        return;
      }
      const built = buildCreatives(edition);
      if (built.missing) {
        res.status(409).json({ error: built.missing });
        return;
      }
      const { orders } = await loadStore();
      const budgetMinor = Math.round(budgetEGP * 100);
      const economics = campaignEconomics(orders, budgetMinor);
      const id = newId("cmp");
      const campaign = {
        id,
        kind: "campaign",
        status: "draft",
        readyToLaunch: false,
        productSlug: slug,
        productTitle: str(edition.title),
        objective: "OUTCOME_SALES",
        adSet: {
          name: `${str(edition.title).slice(0, 40)} — مصر`,
          geo: "EG",
          ageMin: Number(body.ageMin) || 24,
          ageMax: Number(body.ageMax) || 45,
          placements: ["feed", "story", "reels"],
          dailyBudgetMinor: budgetMinor,
          optimisation: "CONVERSATIONS",
        },
        primaryText: [
          str(edition.title),
          `${num(edition.priceEGPMinor) !== null ? egpText(num(edition.priceEGPMinor) ?? 0) : ""} — ${COD_LINE}.`,
          `${DELIVERY_LINE}.`,
          "اطلبه من مداد 👇",
        ]
          .filter(Boolean)
          .join("\n"),
        headline: str(edition.title).slice(0, 40),
        creativeIds: built.creatives.map((c) => c.id),
        economics,
        blockers: economics.blockers,
        createdAt: new Date().toISOString(),
      };
      await Promise.all(built.creatives.map((c) => setDoc(CREATIVES, String(c.id), c)));
      await setDoc(CAMPAIGNS, id, campaign);
      await recordStudioEvent("campaign", `مسودة حملة لـ «${str(edition.title)}» مستنية موافقتك`, {
        kind: "campaign",
        campaignId: id,
      });
      res.json({ campaign, creatives: built.creatives });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- approve / reject a queue item (never posts, never spends) ---- */
  app.post("/api/owner/queue/decision", requireOwner, async (req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const kind = String(body.kind || "");
      const id = String(body.id || "");
      const decision = String(body.decision || "");
      const collections: Record<string, string> = {
        post: POSTS,
        creative_feed: CREATIVES,
        creative_story: CREATIVES,
        campaign: CAMPAIGNS,
      };
      const collection = collections[kind];
      if (!collection || !id) {
        res.status(400).json({ error: "عنصر غير معروف" });
        return;
      }
      if (!["approve", "reject"].includes(decision)) {
        res.status(400).json({ error: "قرار غير معروف" });
        return;
      }
      const existing = await getDoc<Record<string, unknown>>(collection, id);
      if (!existing) {
        res.status(404).json({ error: "العنصر مش موجود" });
        return;
      }
      const status = decision === "approve" ? "approved_waiting_publisher" : "rejected";
      await patchDoc(collection, id, {
        status,
        decidedAt: new Date().toISOString(),
        note:
          decision === "approve"
            ? "موافقتك مسجّلة — النشر نفسه لسه محتاج الناشر"
            : "مرفوض — مش هينشر",
      });
      res.json({ ok: true, id, status });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- supplier cost per product (the owner types it; nothing is guessed) ---- */
  app.get("/api/owner/product-costs", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const rows = await listCollection<Record<string, unknown>>(COSTS, 100);
      res.json({ costs: rows });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  app.post("/api/owner/product-cost", requireOwner, async (req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const productId = String(body.productId || "").trim();
      const raw = String(body.costEGP ?? "").trim();
      if (!productId) {
        res.status(400).json({ error: "اختار المنتج" });
        return;
      }
      if (raw === "") {
        res.json({ ok: true, productId, costMinor: null, note: "اتشالت — مفيش تكلفة مسجّلة للمنتج ده" });
        return;
      }
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0) {
        res.status(400).json({ error: "اكتب تكلفة صحيحة بالجنيه" });
        return;
      }
      const costMinor = Math.round(value * 100);
      await setDoc(COSTS, productId, {
        productId,
        costMinor,
        updatedAt: new Date().toISOString(),
      });
      res.json({ ok: true, productId, costMinor });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- academy ---- */
  app.get("/api/owner/academy", requireOwner, (_req: Request, res: Response) => {
    res.json({ scripts: ACADEMY });
  });

  /* ---- ask AMUN to make a product (MIDAD never generates) ---- */
  app.post("/api/owner/product-request", requireOwner, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const title = String(body.title || "").trim().slice(0, 400);
      const brief = String(body.brief || "").trim().slice(0, 1200);
      if (title.length < 3) {
        res.status(400).json({ error: "اكتب اسم المنتج — ٣ حروف على الأقل (آمون بيرفض أقل من كده)" });
        return;
      }
      const result = await requestProductFromAmun({ topic: title, problem: brief });
      await recordStudioEvent("amun_request", `طلب منتج من آمون: «${title}»`, {
        kind: "amun_request",
        requestId: result.requestId,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  app.get("/api/owner/product-requests", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const requests = await listQueue("amun_requests");
      res.json({ requests });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- learning pass ---- */
  app.get("/api/owner/learning", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const { orders, editions } = await loadStore();
      res.json(buildLearning(orders, editions));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  app.post("/api/owner/learning/run", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const { orders, editions } = await loadStore();
      const result = buildLearning(orders, editions);
      await Promise.all(
        result.proposals.map((proposal) =>
          setDoc(PROPOSALS, String(proposal.id), {
            ...proposal,
            status: "proposed",
            runAt: result.generatedAt,
          })
        )
      );
      res.json({ ...result, saved: result.proposals.length });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- approvals inbox ---- */
  app.get("/api/owner/inbox", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const [posts, creatives, campaigns, products, orders] = await Promise.all([
        listQueue(POSTS),
        listQueue(CREATIVES),
        listQueue(CAMPAIGNS),
        listCollection<Record<string, unknown>>("products", 100),
        listCollection<OrderRow>("orders", ORDER_CAP),
      ]);

      const items: Array<Record<string, unknown>> = [];

      for (const post of posts) {
        if (post.status !== "pending_approval") continue;
        items.push({
          id: String(post.id),
          kind: "post",
          title: `بوست ${str(post.day)} — ${str(post.productTitle)}`,
          why: "مستني موافقتك قبل ما يتسلّم للناشر",
          createdAt: str(post.createdAt),
          imageUrl: str(post.imageUrl),
          canDecide: true,
        });
      }

      for (const creative of creatives) {
        if (creative.status !== "pending_approval") continue;
        items.push({
          id: String(creative.id),
          kind: str(creative.kind),
          title: `كرييتف ${str(creative.ratio)} — ${str(creative.productTitle)}`,
          why: "مستني موافقتك قبل ما يدخل حملة",
          createdAt: str(creative.createdAt),
          imageUrl: str(creative.imageUrl),
          canDecide: true,
        });
      }

      for (const campaign of campaigns) {
        if (campaign.status !== "draft") continue;
        items.push({
          id: String(campaign.id),
          kind: "campaign",
          title: `حملة إعلانية — ${str(campaign.productTitle)}`,
          why: "مسودة، محتاجة موافقتك",
          createdAt: str(campaign.createdAt),
          canDecide: true,
        });
      }

      for (const product of products) {
        if (str(product.status) !== "ready") continue;
        const design = (product.designConfig ?? {}) as Record<string, unknown>;
        const assets = Array.isArray(product.assets) ? (product.assets as unknown[]) : [];
        items.push({
          id: str(product.id),
          kind: "product",
          title: `منتج جاهز للنشر — ${str(product.title)}`,
          why: "المنتج اتجهّز ومستني صفحة النشر",
          createdAt: str(product.updatedAt),
          canDecide: false,
          href: `/app/prepare/${str(product.id)}`,
          priceMinor: num(product.priceEGPMinor),
          imageUrl: str(design.coverImageUrl),
          description: str(product.description).slice(0, 220),
          itemsCount: Array.isArray(product.items) ? (product.items as unknown[]).length : 0,
          assetsCount: assets.length,
          hasCover: Boolean(str(design.coverImageUrl)),
          status: str(product.status),
        });
      }

      for (const order of orders) {
        if (!["pending_review", "awaiting_transfer"].includes(str(order.status))) continue;
        items.push({
          id: str(order.code),
          kind: "order",
          title: `أوردر ${str(order.code)} — ${str(order.customerName)}`,
          why: "مستني تأكيد قبل الشحن",
          createdAt: str(order.createdAt),
          amountMinor: orderValue(order),
          canDecide: true,
        });
      }

      items.sort((a, b) => str(b.createdAt).localeCompare(str(a.createdAt)));
      res.json({ count: items.length, items });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  app.get("/api/owner/inbox/count", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const [posts, creatives, campaigns, orders] = await Promise.all([
        listQueue(POSTS),
        listQueue(CREATIVES),
        listQueue(CAMPAIGNS),
        listCollection<OrderRow>("orders", ORDER_CAP),
      ]);
      const count =
        posts.filter((p) => p.status === "pending_approval").length +
        creatives.filter((c) => c.status === "pending_approval").length +
        campaigns.filter((c) => c.status === "draft").length +
        orders.filter((o) => ["pending_review", "awaiting_transfer"].includes(str(o.status))).length;
      res.json({ count });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  /* ---- notification events ---- */
  app.get("/api/owner/notifications", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const events = await listQueue(EVENTS);
      res.json({
        unread: events.filter((event) => event.read !== true).length,
        events: events.slice(0, 40),
        push: {
          available: Boolean((process.env.VAPID_PUBLIC_KEY ?? "").trim()),
          missing: (process.env.VAPID_PUBLIC_KEY ?? "").trim()
            ? null
            : "الإشعار على الموبايل (Web Push) محتاج مفاتيح VAPID مجانية تتحط على السيرفر — لحد ما تتحط، الإشعارات بتظهر جوه الاستوديو والجرس بيعدّها",
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });

  app.post("/api/owner/notifications/read", requireOwner, async (_req: Request, res: Response) => {
    if (!ensureCredentials(res)) return;
    try {
      const events = await listQueue(EVENTS);
      const unread = events.filter((event) => event.read !== true);
      await Promise.all(unread.map((event) => patchDoc(EVENTS, String(event.id), { read: true })));
      res.json({ ok: true, marked: unread.length });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "err" });
    }
  });
}
