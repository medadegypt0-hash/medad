import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Check,
  Copy,
  Inbox,
  Megaphone,
  NotebookText,
  RefreshCw,
  Send,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/* Types mirrored from /api/owner/*                                    */
/* ------------------------------------------------------------------ */

interface NumbersPayload {
  generatedAt: string;
  ordersLoaded: number;
  truncated: boolean;
  today: { orders: number; valueMinor: number; delivered: number; rejected: number };
  week: { days: number; orders: number; valueMinor: number; delivered: number; rejected: number };
  aov: { valueMinor: number; basis: number } | null;
  deliveryRate: { pct: number | null; delivered: number; closed: number; missing: string | null };
  visitors: { value: number | null; week: number; days: number; note: string; missing: string | null };
  bestSellers: Array<{ id: string; title: string; qty: number; valueMinor: number }>;
  noSales: Array<{ slug: string; title: string; priceMinor: number | null; imageUrl: string }>;
  needsCall: Array<{
    code: string;
    customerName: string;
    phone: string;
    governorate: string;
    valueMinor: number;
    createdAt: string;
    status: string;
    productTitle: string;
  }>;
  cancelled: Array<{
    code: string;
    customerName: string;
    governorate: string;
    valueMinor: number;
    createdAt: string;
    reason: string;
  }>;
  refused: Array<{ code: string; customerName: string; governorate: string; valueMinor: number; createdAt: string }>;
}

interface MoneyPayload {
  generatedAt: string;
  ordersLoaded: number;
  collected: { valueMinor: number; orders: number };
  withCourier: { valueMinor: number; orders: number };
  expected: { valueMinor: number; orders: number };
  shippingCharged: { valueMinor: number; note: string };
  returns: { valueMinor: number; orders: number };
  afterReturns: { valueMinor: number; note: string };
  supplierCost: { valueMinor: number | null; units?: number; missing: string | null };
  netProfit: { valueMinor: number | null; missing: string | null; formula?: string };
  payout: { valueMinor: null; missing: string };
}

interface QueueItem {
  id?: string;
  kind?: string;
  status?: string;
  createdAt?: string;
  day?: string;
  productSlug?: string;
  productTitle?: string;
  imageUrl?: string;
  priceMinor?: number | null;
  caption?: string;
  hashtags?: string[];
  cta?: string;
  ratio?: string;
  headline?: string;
  priceLine?: string;
  codLine?: string;
  deliveryLine?: string;
  primaryText?: string;
  adSet?: { dailyBudgetMinor?: number; ageMin?: number; ageMax?: number; geo?: string; placements?: string[] };
  economics?: {
    budgetMinor?: number;
    deliveryRate?: number | null;
    aovMinor?: number | null;
    supportsBudget?: boolean;
    blockers?: string[];
    note?: string | null;
    breakEvenCostPerOrder?: { valueMinor: null; missing: string };
  };
  blockers?: string[];
  readyToLaunch?: boolean;
}

interface QueuePayload {
  posts: QueueItem[];
  creatives: QueueItem[];
  campaigns: QueueItem[];
}

interface EditionOption {
  slug: string;
  title: string;
  priceMinor: number | null;
  imageUrl: string;
}

interface AcademyScript {
  id: string;
  group: string;
  title: string;
  body: string;
}

interface Proposal {
  id: string;
  kind: string;
  title: string;
  why: string;
  evidence: string[];
  confidence: string;
  action: string;
}

interface LearningPayload {
  generatedAt: string;
  ordersLoaded: number;
  realOrders: number;
  proposals: Proposal[];
  never: string;
}

interface InboxItem {
  id: string;
  kind: string;
  title: string;
  why: string;
  createdAt: string;
  imageUrl?: string;
  amountMinor?: number | null;
  canDecide?: boolean;
  href?: string;
  priceMinor?: number | null;
  description?: string;
  itemsCount?: number;
  assetsCount?: number;
  hasCover?: boolean;
}

interface InboxPayload {
  count: number;
  items: InboxItem[];
}

interface NotificationPayload {
  unread: number;
  events: Array<{ id?: string; type?: string; title?: string; at?: string; read?: boolean }>;
  push: { available: boolean; missing: string | null };
}

type TabKey = "inbox" | "numbers" | "money" | "content" | "creatives" | "campaign" | "academy" | "learning";

const TABS: Array<{ key: TabKey; ar: string; icon: typeof BarChart3 }> = [
  { key: "inbox", ar: "الموافقات", icon: Inbox },
  { key: "numbers", ar: "الأرقام", icon: BarChart3 },
  { key: "money", ar: "الفلوس", icon: Wallet },
  { key: "content", ar: "المحتوى", icon: Sparkles },
  { key: "creatives", ar: "الإعلانات", icon: Megaphone },
  { key: "campaign", ar: "الحملة", icon: Megaphone },
  { key: "academy", ar: "الأكاديمية", icon: NotebookText },
  { key: "learning", ar: "التعلّم", icon: RefreshCw },
];

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

function egp(minor: number | null | undefined): string {
  if (minor === null || minor === undefined || !Number.isFinite(minor)) return "—";
  const value = minor / 100;
  return `${value.toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })} ج.م`;
}

function cairoDate(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ar-EG", {
    timeZone: "Africa/Cairo",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

async function getJson<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  return data as T;
}

async function postJson<T>(url: string, token: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  return data as T;
}

/* ------------------------------------------------------------------ */
/* Small UI pieces                                                     */
/* ------------------------------------------------------------------ */

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-[16px] border border-[rgba(212,175,55,0.16)] bg-[#0F1420] p-4 ${className}`}
    >
      {children}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  unavailable,
}: {
  label: string;
  value: string;
  sub?: string;
  unavailable?: string;
}) {
  return (
    <Card className="min-w-0">
      <p className="font-ui text-[11px] text-[#8A93A5]">{label}</p>
      {unavailable ? (
        <>
          <p className="mt-1 font-display text-[18px] text-[#8A93A5]">غير متاح</p>
          <p className="mt-1 font-ui text-[10px] leading-4 text-[#6F7789]">{unavailable}</p>
        </>
      ) : (
        <>
          <p className="mt-1 font-display text-[20px] font-bold text-[#F2EDE3]">{value}</p>
          {sub ? <p className="mt-1 font-ui text-[10px] text-[#8A93A5]">{sub}</p> : null}
        </>
      )}
    </Card>
  );
}

function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-display text-[15px] font-bold text-[#F2EDE3]">{children}</h3>
      {hint ? <span className="font-ui text-[10px] text-[#8A93A5]">{hint}</span> : null}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-[12px] border border-dashed border-[rgba(255,255,255,0.10)] bg-[#0B0F18] px-4 py-6 text-center font-ui text-[12px] leading-6 text-[#8A93A5]">
      {children}
    </div>
  );
}

function CopyButton({ text, label = "نسخ" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1600);
        });
      }}
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-3 py-1.5 font-ui text-[11px] text-[#E8C766]"
    >
      {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {done ? "اتنسخ" : label}
    </button>
  );
}

function StatusPill({ status }: { status?: string }) {
  const map: Record<string, { ar: string; color: string }> = {
    pending_approval: { ar: "مستني موافقتك", color: "#E8C766" },
    approved_waiting_publisher: { ar: "موافق عليه — للناشر", color: "#7BD88F" },
    rejected: { ar: "مرفوض", color: "#E27D7D" },
    draft: { ar: "مسودة", color: "#8A93A5" },
  };
  const meta = map[status ?? ""] ?? { ar: status ?? "", color: "#8A93A5" };
  return (
    <span
      className="rounded-full px-2 py-0.5 font-ui text-[10px]"
      style={{ color: meta.color, border: `1px solid ${meta.color}55` }}
    >
      {meta.ar}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Creative previews                                                   */
/* ------------------------------------------------------------------ */

function FeedCreativePreview({ item }: { item: QueueItem }) {
  return (
    <div className="mx-auto w-full max-w-[360px] overflow-hidden rounded-[14px] border border-[rgba(255,255,255,0.10)] bg-[#0B0F18]">
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#D4AF37] font-display text-[12px] font-bold text-[#070A12]">
          م
        </span>
        <div className="min-w-0">
          <p className="font-ui text-[11px] font-semibold text-[#F2EDE3]">medad_egypt</p>
          <p className="font-ui text-[9px] text-[#8A93A5]">مُموّل · إعلان</p>
        </div>
      </div>
      <div className="relative aspect-square w-full overflow-hidden bg-[#131A28]">
        {item.imageUrl ? (
          <img src={item.imageUrl} alt={item.headline ?? ""} className="h-full w-full object-cover" />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-[rgba(7,10,18,0.85)] via-transparent to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-3">
          <p className="font-display text-[15px] font-bold leading-6 text-[#F7F2E7]">{item.headline}</p>
          {item.priceLine ? (
            <p className="mt-0.5 font-ui text-[13px] font-semibold text-[#E8C766]">{item.priceLine}</p>
          ) : null}
          <p className="mt-1 font-ui text-[10px] text-[#D6D0C4]">
            {item.codLine} · {item.deliveryLine}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-[rgba(255,255,255,0.08)] px-3 py-2">
        <p className="truncate font-ui text-[10px] text-[#8A93A5]">{item.caption?.split("\n")[0]}</p>
        <span className="whitespace-nowrap rounded-[6px] bg-[#D4AF37] px-2 py-1 font-ui text-[10px] font-bold text-[#070A12]">
          {item.cta ?? "اطلبه"}
        </span>
      </div>
    </div>
  );
}

function StoryCreativePreview({ item }: { item: QueueItem }) {
  return (
    <div className="mx-auto w-full max-w-[260px] overflow-hidden rounded-[26px] border-[6px] border-[#1A2130] bg-[#0B0F18] shadow-[0_10px_40px_rgba(0,0,0,0.45)]">
      <div className="relative aspect-[9/16] w-full overflow-hidden bg-[#131A28]">
        {item.imageUrl ? (
          <img src={item.imageUrl} alt={item.headline ?? ""} className="h-full w-full object-cover" />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-[rgba(7,10,18,0.92)] via-[rgba(7,10,18,0.15)] to-[rgba(7,10,18,0.55)]" />
        <div className="absolute inset-x-0 top-0 flex gap-1 p-2">
          <span className="h-[2px] flex-1 rounded bg-[rgba(255,255,255,0.85)]" />
          <span className="h-[2px] flex-1 rounded bg-[rgba(255,255,255,0.35)]" />
          <span className="h-[2px] flex-1 rounded bg-[rgba(255,255,255,0.35)]" />
        </div>
        <div className="absolute inset-x-0 top-4 flex items-center gap-1.5 px-3">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D4AF37] font-display text-[10px] font-bold text-[#070A12]">
            م
          </span>
          <span className="font-ui text-[10px] text-[#F2EDE3]">medad_egypt</span>
          <span className="font-ui text-[9px] text-[#B9B2A5]">إعلان</span>
        </div>
        <div className="absolute inset-x-0 bottom-0 p-3">
          <p className="font-display text-[16px] font-bold leading-6 text-[#F7F2E7]">{item.headline}</p>
          {item.priceLine ? (
            <p className="mt-1 font-display text-[15px] font-bold text-[#E8C766]">{item.priceLine}</p>
          ) : null}
          <p className="mt-1 font-ui text-[10px] leading-4 text-[#D6D0C4]">
            {item.codLine}
            <br />
            {item.deliveryLine}
          </p>
          <div className="mt-2 rounded-[8px] bg-[#D4AF37] py-1.5 text-center font-ui text-[11px] font-bold text-[#070A12]">
            {item.cta ?? "اطلبه من مداد"}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main view                                                           */
/* ------------------------------------------------------------------ */

export function OwnerStudioView({
  lang,
  token,
  credentialsMissing,
}: {
  lang: "ar" | "en";
  token: string;
  credentialsMissing: boolean;
}) {
  const [tab, setTab] = useState<TabKey>("inbox");
  const [numbers, setNumbers] = useState<NumbersPayload | null>(null);
  const [money, setMoney] = useState<MoneyPayload | null>(null);
  const [queue, setQueue] = useState<QueuePayload | null>(null);
  const [inbox, setInbox] = useState<InboxPayload | null>(null);
  const [notifications, setNotifications] = useState<NotificationPayload | null>(null);
  const [bellOpen, setBellOpen] = useState(false);
  const [amunTitle, setAmunTitle] = useState("");
  const [amunPhase, setAmunPhase] = useState<"idle" | "running" | "slow">("idle");
  const [costs, setCosts] = useState<Record<string, number>>({});
  const [costDraft, setCostDraft] = useState<Record<string, string>>({});
  const [amunResult, setAmunResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [amunBrief, setAmunBrief] = useState("");
  const [editions, setEditions] = useState<EditionOption[]>([]);
  const [academy, setAcademy] = useState<AcademyScript[]>([]);
  const [learning, setLearning] = useState<LearningPayload | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadNumbers = useCallback(async () => {
    if (!token) return;
    setNumbers(await getJson<NumbersPayload>("/api/owner/numbers", token));
  }, [token]);

  const loadMoney = useCallback(async () => {
    if (!token) return;
    setMoney(await getJson<MoneyPayload>("/api/owner/money", token));
  }, [token]);

  const loadQueue = useCallback(async () => {
    if (!token) return;
    setQueue(await getJson<QueuePayload>("/api/owner/queue", token));
  }, [token]);

  const loadEditions = useCallback(async () => {
    if (!token) return;
    const data = await getJson<{ products: Array<Record<string, unknown>> }>("/api/studio/products", token);
    const rows = (data.products ?? [])
      .map((p) => ({
        slug: String(p.slug ?? ""),
        title: String(p.title ?? ""),
        priceMinor: typeof p.priceEGPMinor === "number" ? p.priceEGPMinor : null,
        imageUrl: String(
          (p.designConfig as Record<string, unknown> | undefined)?.coverImageUrl ?? p.coverImageUrl ?? ""
        ),
        status: String(p.status ?? ""),
      }))
      .filter((p) => p.slug && p.status === "published");
    setEditions(rows);
  }, [token]);

  const loadCosts = useCallback(async () => {
    if (!token) return;
    const data = await getJson<{ costs: Array<{ productId?: string; costMinor?: number }> }>(
      "/api/owner/product-costs",
      token
    );
    const map: Record<string, number> = {};
    for (const row of data.costs ?? []) {
      if (row.productId && typeof row.costMinor === "number") map[row.productId] = row.costMinor;
    }
    setCosts(map);
  }, [token]);

  const loadAcademy = useCallback(async () => {
    if (!token) return;
    const data = await getJson<{ scripts: AcademyScript[] }>("/api/owner/academy", token);
    setAcademy(data.scripts ?? []);
  }, [token]);

  const loadLearning = useCallback(async () => {
    if (!token) return;
    setLearning(await getJson<LearningPayload>("/api/owner/learning", token));
  }, [token]);

  const loadInbox = useCallback(async () => {
    if (!token) return;
    setInbox(await getJson<InboxPayload>("/api/owner/inbox", token));
  }, [token]);

  const loadNotifications = useCallback(async () => {
    if (!token) return;
    setNotifications(await getJson<NotificationPayload>("/api/owner/notifications", token));
  }, [token]);

  useEffect(() => {
    if (!token || credentialsMissing) return;
    setError(null);
    // Opening the studio counts as seeing what was already waiting: the bell then
    // only shows what arrived since. Events stay in the log; only `read` changes.
    void getJson<NotificationPayload>("/api/owner/notifications", token)
      .then((data) => {
        if ((data.unread ?? 0) > 0) {
          return postJson("/api/owner/notifications/read", token, {}).then(() => loadNotifications());
        }
        return undefined;
      })
      .catch(() => undefined);
    Promise.all([
      loadNumbers(),
      loadMoney(),
      loadQueue(),
      loadEditions(),
      loadAcademy(),
      loadLearning(),
      loadInbox(),
      loadNotifications(),
      loadCosts(),
    ]).catch((err: unknown) => setError(err instanceof Error ? err.message : "تعذر تحميل الاستوديو"));
  }, [
    token,
    credentialsMissing,
    loadNumbers,
    loadMoney,
    loadQueue,
    loadEditions,
    loadAcademy,
    loadLearning,
    loadInbox,
    loadNotifications,
    loadCosts,
  ]);

  const run = async (label: string, fn: () => Promise<void>, successText?: string) => {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (successText) setNotice(successText);
    } catch (err) {
      setError(err instanceof Error ? err.message : "حصل خطأ");
    } finally {
      setBusy(null);
    }
  };

  const pendingCount = useMemo(() => {
    if (!queue) return 0;
    return [...queue.posts, ...queue.creatives, ...queue.campaigns].filter(
      (item) => item.status === "pending_approval" || item.status === "draft"
    ).length;
  }, [queue]);

  const sendAmunRequest = async () => {
    const title = amunTitle.trim();
    if (!title || amunPhase !== "idle") return;
    setAmunPhase("running");
    setAmunResult(null);
    const slowTimer = window.setTimeout(() => setAmunPhase("slow"), 90_000);
    try {
      const result = await postJson<{ message?: string; briefId?: string; forwarded?: boolean }>(
        "/api/owner/product-request",
        token,
        { title, brief: amunBrief }
      );
      setAmunResult({
        ok: result.forwarded !== false,
        text: result.message ?? "الطلب اتسجل عند مداد",
      });
      setAmunTitle("");
      setAmunBrief("");
      void loadNotifications();
    } catch (err) {
      setAmunResult({
        ok: false,
        text: err instanceof Error ? err.message : "تعذر إرسال الطلب لآمون",
      });
    } finally {
      window.clearTimeout(slowTimer);
      setAmunPhase("idle");
    }
  };

  const decideInbox = (item: InboxItem, decision: "approve" | "reject") =>
    run(
      `inbox-${item.id}`,
      async () => {
        if (item.kind === "order") {
          if (decision === "approve") {
            await postJson(`/api/orders/${encodeURIComponent(item.id)}/approve`, token, {});
          } else {
            const reason = window.prompt("سبب الرفض؟", "العميل مش متاح للتأكيد");
            if (!reason) return;
            await postJson(`/api/orders/${encodeURIComponent(item.id)}/reject`, token, { reason });
          }
        } else {
          await postJson("/api/owner/queue/decision", token, {
            kind: item.kind,
            id: item.id,
            decision,
          });
        }
        await Promise.all([loadInbox(), loadQueue(), loadNotifications()]);
      },
      decision === "approve" ? "اتسجّلت موافقتك" : "اترفض"
    );

  if (credentialsMissing) {
    return (
      <Card>
        <p className="font-ui text-[13px] text-[#E8C766]">السيرفر مش موصول بـ Firestore.</p>
        <p className="mt-2 font-ui text-[12px] leading-6 text-[#8A93A5]">
          الاستوديو بيقرأ أوردرات ومنتجات حقيقية، فمن غير مفاتيح السيرفر مفيش أرقام تتعرض. راجع إعدادات Render.
        </p>
      </Card>
    );
  }

  return (
    <div className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">استوديو المالك</h2>
          <p className="mt-1 font-ui text-[11px] text-[#8A93A5]">
            أرقام وفلوس ومحتوى وحملات — كل رقم هنا من أوردر أو منتج حقيقي، واللي مش موجود بيقولك ناقص إيه.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !bellOpen;
              setBellOpen(next);
              if (next && (notifications?.unread ?? 0) > 0) {
                void postJson("/api/owner/notifications/read", token, {}).then(() => loadNotifications());
              }
            }}
            aria-label="التنبيهات"
            className="relative inline-flex cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(255,255,255,0.10)] bg-[#131A28] p-2 text-[#C9C3B6]"
          >
            <Bell className="h-3.5 w-3.5" />
            {(notifications?.unread ?? 0) > 0 ? (
              <span className="absolute -top-1.5 -left-1.5 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[#D4AF37] px-1 font-ui text-[9px] font-bold text-[#070A12]">
                {notifications?.unread}
              </span>
            ) : null}
          </button>
          <span className="rounded-full border border-[rgba(212,175,55,0.35)] px-2.5 py-1 font-ui text-[10px] text-[#E8C766]">
            {pendingCount} في الطابور
          </span>
          <button
            type="button"
            onClick={() =>
              void run(
                "refresh",
                async () => {
                  await Promise.all([loadNumbers(), loadMoney(), loadQueue(), loadLearning()]);
                },
                "اتحدّث"
              )
            }
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-[rgba(255,255,255,0.10)] bg-[#131A28] px-3 py-1.5 font-ui text-[11px] text-[#C9C3B6]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy === "refresh" ? "animate-spin" : ""}`} />
            تحديث
          </button>
        </div>
      </div>

      <div className="mb-4 flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 font-ui text-[11px] transition-colors ${
                active
                  ? "border-[#D4AF37] bg-[rgba(212,175,55,0.12)] text-[#F2EDE3]"
                  : "border-[rgba(255,255,255,0.10)] bg-[#0F1420] text-[#8A93A5]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.ar}
            </button>
          );
        })}
      </div>

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-[12px] border border-[rgba(226,125,125,0.35)] bg-[rgba(226,125,125,0.08)] px-3 py-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E27D7D]" />
          <p className="font-ui text-[11px] leading-5 text-[#F0C9C9]">{error}</p>
        </div>
      ) : null}
      {notice ? (
        <div className="mb-4 flex items-start gap-2 rounded-[12px] border border-[rgba(123,216,143,0.35)] bg-[rgba(123,216,143,0.08)] px-3 py-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#7BD88F]" />
          <p className="font-ui text-[11px] leading-5 text-[#CDEBD5]">{notice}</p>
        </div>
      ) : null}

      {bellOpen ? (
        <Card className="mb-4">
          <SectionTitle hint={notifications?.push.available ? "Web Push مفعّل" : "جوه الاستوديو بس"}>
            التنبيهات
          </SectionTitle>
          {(notifications?.events ?? []).length === 0 ? (
            <Empty>مفيش تنبيهات لسه — أي عنصر جديد يدخل الطابور هيظهر هنا.</Empty>
          ) : (
            <ul className="space-y-2">
              {(notifications?.events ?? []).slice(0, 12).map((event) => (
                <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(255,255,255,0.06)] pb-2 last:border-0">
                  <span className="font-ui text-[11px] text-[#F2EDE3]">{event.title}</span>
                  <span className="font-ui text-[10px] text-[#8A93A5]">{cairoDate(event.at)}</span>
                </li>
              ))}
            </ul>
          )}
          {notifications?.push.missing ? (
            <p className="mt-2 font-ui text-[10px] leading-5 text-[#6F7789]">{notifications.push.missing}</p>
          ) : null}
        </Card>
      ) : null}

      {tab === "inbox" ? (
        <InboxTab
          data={inbox}
          busy={busy}
          onDecision={decideInbox}
          onOpen={(href) => {
            window.location.href = href;
          }}
        />
      ) : tab === "numbers" ? (
        <NumbersTab data={numbers} />
      ) : tab === "money" ? (
        <MoneyTab
          data={money}
          editions={editions}
          costs={costs}
          drafts={costDraft}
          busy={busy}
          onDraft={(id, value) => setCostDraft((prev) => ({ ...prev, [id]: value }))}
          onSave={(id) =>
            run(
              `cost-${id}`,
              async () => {
                await postJson("/api/owner/product-cost", token, {
                  productId: id,
                  costEGP: costDraft[id] ?? "",
                });
                await Promise.all([loadCosts(), loadMoney()]);
              },
              "اتحفظت تكلفة المورد"
            )
          }
        />
      ) : tab === "content" ? (
        <div className="space-y-4">
          <Card>
            <SectionTitle hint="مداد بيطلب — آمون بيصنع">منتج جديد من آمون</SectionTitle>
            <div className="grid gap-2 md:grid-cols-3">
              <input
                value={amunTitle}
                onChange={(event) => setAmunTitle(event.target.value)}
                placeholder="اسم المنتج المطلوب"
                className="rounded-[10px] border border-[rgba(255,255,255,0.12)] bg-[#0B0F18] px-3 py-2 font-ui text-[12px] text-[#F2EDE3]"
              />
              <input
                value={amunBrief}
                onChange={(event) => setAmunBrief(event.target.value)}
                placeholder="فكرة سريعة (اختياري)"
                className="rounded-[10px] border border-[rgba(255,255,255,0.12)] bg-[#0B0F18] px-3 py-2 font-ui text-[12px] text-[#F2EDE3]"
              />
              <button
                type="button"
                disabled={!amunTitle.trim() || amunPhase !== "idle"}
                onClick={() => void sendAmunRequest()}
                className="midad-gold-btn inline-flex cursor-pointer items-center justify-center gap-1.5 px-4 py-2 font-ui text-[11px] font-bold disabled:opacity-50"
              >
                <Send className={`h-3.5 w-3.5 ${amunPhase !== "idle" ? "animate-pulse" : ""}`} />
                {amunPhase === "running"
                  ? "بيشتغل…"
                  : amunPhase === "slow"
                    ? "آمون بياخد وقت…"
                    : "اطلب من آمون"}
              </button>
            </div>
            <p className="mt-2 font-ui text-[10px] leading-4 text-[#8A93A5]">
              مداد مش بيولّد منتجات. الطلب بيتسجل ويروح لآمون، ولما يرجع المنتج بينزل هنا جاهز.
            </p>
            {amunPhase === "slow" ? (
              <p className="mt-2 rounded-[10px] border border-[rgba(232,199,102,0.35)] bg-[rgba(232,199,102,0.08)] px-3 py-2 font-ui text-[11px] leading-5 text-[#E8C766]">
                آمون بياخد وقت، الطلب اتسجل وهرجعلك.
              </p>
            ) : null}
            {amunResult ? (
              <p
                className={`mt-2 rounded-[10px] border px-3 py-2 font-ui text-[11px] leading-5 ${
                  amunResult.ok
                    ? "border-[rgba(123,216,143,0.35)] bg-[rgba(123,216,143,0.08)] text-[#CDEBD5]"
                    : "border-[rgba(226,125,125,0.35)] bg-[rgba(226,125,125,0.08)] text-[#F0C9C9]"
                }`}
              >
                {amunResult.text}
              </p>
            ) : null}
          </Card>
          <ContentTab
          queue={queue}
          busy={busy}
          onGenerate={() =>
            run(
              "generate-posts",
              async () => {
                await postJson("/api/owner/content/generate", token, { days: 7 });
                await loadQueue();
              },
              "اتولّد أسبوع بوستات — كلها مستنية موافقتك"
            )
          }
          onDecision={(item, decision) =>
            run(
              `decide-${item.id}`,
              async () => {
                await postJson("/api/owner/queue/decision", token, {
                  kind: item.kind,
                  id: item.id,
                  decision,
                });
                await loadQueue();
              },
              decision === "approve" ? "اتسجّلت موافقتك — مستني الناشر" : "اترفض"
            )
          }
        />
        </div>
      ) : tab === "creatives" ? (
        <CreativesTab
          editions={editions}
          queue={queue}
          busy={busy}
          onBuild={(slug) =>
            run(
              "build-creatives",
              async () => {
                await postJson("/api/owner/creatives/generate", token, { productSlug: slug });
                await loadQueue();
              },
              "اتعمل كرييتف فيد وستوري للمنتج"
            )
          }
          onDecision={(item, decision) =>
            run(
              `decide-${item.id}`,
              async () => {
                await postJson("/api/owner/queue/decision", token, {
                  kind: item.kind,
                  id: item.id,
                  decision,
                });
                await loadQueue();
              },
              decision === "approve" ? "اتسجّلت موافقتك — مستني الناشر" : "اترفض"
            )
          }
        />
      ) : tab === "campaign" ? (
        <CampaignTab
          editions={editions}
          queue={queue}
          busy={busy}
          token={token}
          onDraft={async (slug, budget, ageMin, ageMax) => {
            await run(
              "campaign",
              async () => {
                await postJson("/api/owner/campaign/draft", token, {
                  productSlug: slug,
                  dailyBudgetEGP: budget,
                  ageMin,
                  ageMax,
                });
                await loadQueue();
              },
              "اتعملت مسودة حملة — مش هتشتغل غير بموافقتك وحساب إعلانات مربوط"
            );
          }}
        />
      ) : tab === "academy" ? (
        <AcademyTab scripts={academy} />
      ) : (
        <LearningTab
          data={learning}
          busy={busy}
          onRun={() =>
            run(
              "learning",
              async () => {
                await postJson("/api/owner/learning/run", token, {});
                await loadLearning();
              },
              "التعلّم قرأ الأوردرات الحقيقية وطلع مقترحات — نصايح بس"
            )
          }
        />
      )}

      <p className="mt-6 font-ui text-[10px] leading-5 text-[#6F7789]">
        {lang === "ar"
          ? "الاستوديو ده للقراءة والتجهيز: مش بيصرف، مش بيبعت رسالة لعميل، مش بيغيّر سعر، ومش بينشر — أي تنفيذ محتاج موافقتك."
          : "Read-and-prepare only: no spend, no customer messages, no price changes, no publishing."}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Numbers tab                                                         */
/* ------------------------------------------------------------------ */

function NumbersTab({ data }: { data: NumbersPayload | null }) {
  if (!data) return <Empty>بيتم تحميل الأرقام من الأوردرات…</Empty>;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="أوردرات النهارده" value={String(data.today.orders)} sub={egp(data.today.valueMinor)} />
        <Stat label={`أوردرات آخر ${data.week.days} أيام`} value={String(data.week.orders)} sub={egp(data.week.valueMinor)} />
        <Stat
          label="متوسط قيمة الأوردر"
          value={data.aov ? egp(data.aov.valueMinor) : "—"}
          unavailable={data.aov ? undefined : "مفيش أوردرات في آخر ٧ أيام"}
        />
        <Stat
          label="نسبة التسليم"
          value={data.deliveryRate.pct !== null ? `${data.deliveryRate.pct}%` : "—"}
          sub={`${data.deliveryRate.delivered} مسلّم من ${data.deliveryRate.closed} مقفول`}
          unavailable={data.deliveryRate.pct === null ? data.deliveryRate.missing ?? "مفيش بيانات" : undefined}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="زيارات النهارده"
          value={String(data.visitors.value ?? 0)}
          sub={`${data.visitors.week} في ${data.visitors.days} أيام`}
        />
        <Stat label="أوردرات اتسلّمت (٧ أيام)" value={String(data.week.delivered)} />
        <Stat label="أوردرات اترفضت (٧ أيام)" value={String(data.week.rejected)} />
        <Stat label="أوردرات محمّلة للقراءة" value={String(data.ordersLoaded)} sub={data.truncated ? "آخر ١٠٠ أوردر (سقف القراءة)" : "كل الأوردرات"} />
      </div>

      <Card>
        <SectionTitle hint="من الأوردرات الفعلية">الأكثر مبيعًا (٧ أيام)</SectionTitle>
        {data.bestSellers.length === 0 ? (
          <Empty>مفيش مبيعات في آخر ٧ أيام.</Empty>
        ) : (
          <ul className="space-y-2">
            {data.bestSellers.map((row, index) => (
              <li key={row.id} className="flex items-center justify-between gap-3 border-b border-[rgba(255,255,255,0.06)] pb-2 last:border-0">
                <span className="min-w-0 font-ui text-[12px] text-[#F2EDE3]">
                  {index + 1}. {row.title}
                </span>
                <span className="whitespace-nowrap font-ui text-[11px] text-[#E8C766]">
                  {row.qty} × · {egp(row.valueMinor)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <SectionTitle hint="منتجات منشورة ومحدش طلبها">منتجات من غير مبيعات</SectionTitle>
        {data.noSales.length === 0 ? (
          <Empty>كل المنتجات المنشورة اتطلب منها حاجة.</Empty>
        ) : (
          <div className="flex flex-wrap gap-2">
            {data.noSales.slice(0, 12).map((row) => (
              <span
                key={row.slug}
                className="rounded-full border border-[rgba(255,255,255,0.10)] px-2.5 py-1 font-ui text-[10px] text-[#B9B2A5]"
              >
                {row.title} · {egp(row.priceMinor)}
              </span>
            ))}
            {data.noSales.length > 12 ? (
              <span className="font-ui text-[10px] text-[#8A93A5]">+{data.noSales.length - 12}</span>
            ) : null}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle hint="محتاجة مكالمة تأكيد">أوردرات مفتوحة</SectionTitle>
        {data.needsCall.length === 0 ? (
          <Empty>مفيش أوردرات مفتوحة محتاجة متابعة.</Empty>
        ) : (
          <ul className="space-y-2">
            {data.needsCall.map((row) => (
              <li key={row.code} className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(255,255,255,0.06)] pb-2 last:border-0">
                <span className="font-ui text-[12px] text-[#F2EDE3]">
                  {row.customerName} · {row.phone}
                </span>
                <span className="font-ui text-[11px] text-[#8A93A5]">
                  {row.governorate} · {egp(row.valueMinor)} · {cairoDate(row.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <SectionTitle hint="مرفوض ومسترد">أوردرات ملغية</SectionTitle>
        {data.cancelled.length === 0 && data.refused.length === 0 ? (
          <Empty>مفيش أوردرات مرفوضة أو مستردة.</Empty>
        ) : (
          <ul className="space-y-2">
            {data.cancelled.map((row) => (
              <li key={row.code} className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(255,255,255,0.06)] pb-2 last:border-0">
                <span className="font-ui text-[12px] text-[#E27D7D]">{row.code} · مرفوض</span>
                <span className="font-ui text-[11px] text-[#8A93A5]">
                  {row.governorate} · {egp(row.valueMinor)} · {cairoDate(row.createdAt)}
                </span>
              </li>
            ))}
            {data.refused.map((row) => (
              <li key={row.code} className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(255,255,255,0.06)] pb-2 last:border-0">
                <span className="font-ui text-[12px] text-[#E8C766]">{row.code} · مسترد</span>
                <span className="font-ui text-[11px] text-[#8A93A5]">
                  {row.governorate} · {egp(row.valueMinor)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Money tab                                                           */
/* ------------------------------------------------------------------ */

function MoneyTab({
  data,
  editions,
  costs,
  drafts,
  busy,
  onDraft,
  onSave,
}: {
  data: MoneyPayload | null;
  editions: EditionOption[];
  costs: Record<string, number>;
  drafts: Record<string, string>;
  busy: string | null;
  onDraft: (id: string, value: string) => void;
  onSave: (id: string) => void;
}) {
  if (!data) return <Empty>بيتم تحميل الفلوس من الأوردرات…</Empty>;
  const rows: Array<{ label: string; value: string; hint?: string; missing?: string }> = [
    {
      label: "المحصّل (أوردرات اتسلّمت)",
      value: egp(data.collected.valueMinor),
      hint: `${data.collected.orders} أوردر — الدفع عند الاستلام`,
    },
    {
      label: "لسه عند المندوب",
      value: egp(data.withCourier.valueMinor),
      hint: `${data.withCourier.orders} أوردر اتشحن ولسه متحصّلش`,
    },
    {
      label: "متوقع (أوردرات لسه متشحنتش)",
      value: egp(data.expected.valueMinor),
      hint: `${data.expected.orders} أوردر مفتوح`,
    },
    {
      label: "شحن محصّل من العميل",
      value: egp(data.shippingCharged.valueMinor),
      hint: data.shippingCharged.note,
    },
    {
      label: "مرتجعات",
      value: egp(data.returns.valueMinor),
      hint: `${data.returns.orders} أوردر مسترد`,
    },
    {
      label: "المتبقي بعد المرتجعات",
      value: egp(data.afterReturns.valueMinor),
      hint: data.afterReturns.note,
    },
    {
      label: "تكلفة المورد",
      value: egp(data.supplierCost.valueMinor),
      hint: data.supplierCost.units ? `${data.supplierCost.units} قطعة ليها تكلفة مسجّلة` : undefined,
      missing: data.supplierCost.missing ?? undefined,
    },
    {
      label: "ربح صافي",
      value: egp(data.netProfit.valueMinor),
      hint: data.netProfit.formula,
      missing: data.netProfit.missing ?? undefined,
    },
    { label: "تحويل من المندوب", value: "", missing: data.payout.missing },
  ];
  return (
    <div className="space-y-3">
      <Card>
        <SectionTitle hint="انت اللي بتكتبه — مش رقم بنخمّنه">تكلفة شراء كل منتج من المورد</SectionTitle>
        {editions.length === 0 ? (
          <Empty>مفيش منتجات منشورة.</Empty>
        ) : (
          <div className="space-y-2">
            {editions.slice(0, 12).map((edition) => (
              <div key={edition.slug} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-ui text-[11px] text-[#F2EDE3]">
                  {edition.title}
                </span>
                <span className="font-ui text-[10px] text-[#8A93A5]">
                  بيتبيع بـ {egp(edition.priceMinor)}
                </span>
                <input
                  value={drafts[edition.slug] ?? (costs[edition.slug] ? String(costs[edition.slug] / 100) : "")}
                  onChange={(event) => onDraft(edition.slug, event.target.value)}
                  inputMode="decimal"
                  placeholder="تكلفة ج.م"
                  className="w-[92px] rounded-[8px] border border-[rgba(255,255,255,0.12)] bg-[#0B0F18] px-2 py-1 font-ui text-[11px] text-[#F2EDE3]"
                />
                <button
                  type="button"
                  disabled={busy === `cost-${edition.slug}`}
                  onClick={() => onSave(edition.slug)}
                  className="cursor-pointer rounded-[8px] border border-[rgba(212,175,55,0.4)] px-2.5 py-1 font-ui text-[10px] text-[#E8C766] disabled:opacity-50"
                >
                  احفظ
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 font-ui text-[10px] leading-4 text-[#8A93A5]">
          سيب الخانة فاضية لو مش عارف التكلفة — الاستوديو هيقول «غير متاح» بدل ما يخمّن.
        </p>
      </Card>

      {rows.map((row) => (
        <Card key={row.label}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-ui text-[12px] text-[#C9C3B6]">{row.label}</p>
            {row.missing ? (
              <span className="font-ui text-[11px] text-[#E8C766]">غير متاح</span>
            ) : (
              <span className="font-display text-[16px] font-bold text-[#F2EDE3]">{row.value}</span>
            )}
          </div>
          {row.hint ? <p className="mt-1 font-ui text-[10px] leading-4 text-[#8A93A5]">{row.hint}</p> : null}
          {row.missing ? (
            <p className="mt-1 font-ui text-[10px] leading-4 text-[#8A93A5]">{row.missing}</p>
          ) : null}
        </Card>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Content tab                                                         */
/* ------------------------------------------------------------------ */

function ContentTab({
  queue,
  busy,
  onGenerate,
  onDecision,
}: {
  queue: QueuePayload | null;
  busy: string | null;
  onGenerate: () => void;
  onDecision: (item: QueueItem, decision: "approve" | "reject") => void;
}) {
  const posts = queue?.posts ?? [];
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <SectionTitle hint="من منتجاتك المنشورة وصورها">أسبوع بوستات</SectionTitle>
            <p className="font-ui text-[11px] leading-5 text-[#8A93A5]">
              يولّد ٧ بوستات: كابشن + هاشتاجات + CTA + صورة المنتج نفسه. كلها بتدخل الطابور ومفيش حاجة بتتنشر غير بموافقتك.
            </p>
          </div>
          <button
            type="button"
            onClick={onGenerate}
            className="midad-gold-btn inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 font-ui text-[11px] font-bold"
          >
            <Sparkles className={`h-3.5 w-3.5 ${busy === "generate-posts" ? "animate-pulse" : ""}`} />
            ولّد أسبوع
          </button>
        </div>
      </Card>

      {posts.length === 0 ? (
        <Empty>الطابور فاضي — اضغط «ولّد أسبوع» وهتلاقي ٧ بوستات هنا.</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {posts.map((post) => (
            <Card key={post.id} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-ui text-[11px] text-[#E8C766]">{post.day}</span>
                <StatusPill status={post.status} />
              </div>
              <div className="flex gap-3">
                {post.imageUrl ? (
                  <img
                    src={post.imageUrl}
                    alt={post.productTitle ?? ""}
                    className="h-20 w-20 shrink-0 rounded-[10px] object-cover"
                  />
                ) : null}
                <div className="min-w-0">
                  <p className="truncate font-ui text-[12px] font-semibold text-[#F2EDE3]">{post.productTitle}</p>
                  <p className="mt-1 whitespace-pre-line font-ui text-[10px] leading-5 text-[#B9B2A5]">
                    {post.caption}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {(post.hashtags ?? []).map((tag) => (
                  <span key={tag} className="rounded-full bg-[#131A28] px-2 py-0.5 font-ui text-[9px] text-[#8A93A5]">
                    {tag}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <CopyButton text={`${post.caption}\n\n${(post.hashtags ?? []).join(" ")}`} />
                {post.status === "pending_approval" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onDecision(post, "approve")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-[10px] border border-[rgba(123,216,143,0.45)] px-3 py-1.5 font-ui text-[11px] text-[#7BD88F]"
                    >
                      <Check className="h-3.5 w-3.5" /> موافق
                    </button>
                    <button
                      type="button"
                      onClick={() => onDecision(post, "reject")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-[10px] border border-[rgba(226,125,125,0.45)] px-3 py-1.5 font-ui text-[11px] text-[#E27D7D]"
                    >
                      <X className="h-3.5 w-3.5" /> ارفض
                    </button>
                  </>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Creatives tab                                                       */
/* ------------------------------------------------------------------ */

function CreativesTab({
  editions,
  queue,
  busy,
  onBuild,
  onDecision,
}: {
  editions: EditionOption[];
  queue: QueuePayload | null;
  busy: string | null;
  onBuild: (slug: string) => void;
  onDecision: (item: QueueItem, decision: "approve" | "reject") => void;
}) {
  const [selected, setSelected] = useState("");
  const creatives = queue?.creatives ?? [];
  const feed = creatives.filter((c) => c.kind === "creative_feed");
  const story = creatives.filter((c) => c.kind === "creative_story");

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle hint="صورة المنتج الحقيقية — مفيش صور مولّدة">كرييتف إعلاني</SectionTitle>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            className="min-w-0 flex-1 rounded-[10px] border border-[rgba(255,255,255,0.12)] bg-[#0B0F18] px-3 py-2 font-ui text-[12px] text-[#F2EDE3]"
          >
            <option value="">اختار منتج…</option>
            {editions.map((edition) => (
              <option key={edition.slug} value={edition.slug}>
                {edition.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!selected}
            onClick={() => onBuild(selected)}
            className="midad-gold-btn inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 font-ui text-[11px] font-bold disabled:opacity-50"
          >
            <Sparkles className={`h-3.5 w-3.5 ${busy === "build-creatives" ? "animate-pulse" : ""}`} />
            اعمل كرييتف
          </button>
        </div>
        <p className="mt-2 font-ui text-[10px] leading-4 text-[#8A93A5]">
          لو المنتج ملوش صورة على المتجر، الاستوديو هيقولك كده ومش هيولّد صورة بديلة.
        </p>
      </Card>

      {creatives.length === 0 ? (
        <Empty>مفيش كرييتفات لسه — اختار منتج واعمل واحد.</Empty>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <SectionTitle hint="فيد ١:١">شكل البوست في الفيد</SectionTitle>
            {feed[0] ? (
              <>
                <FeedCreativePreview item={feed[0]} />
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <CopyButton text={`${feed[0].caption}\n\n${(feed[0].hashtags ?? []).join(" ")}`} label="انسخ الكابشن" />
                  {feed[0].status === "pending_approval" ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onDecision(feed[0], "approve")}
                        className="cursor-pointer rounded-[10px] border border-[rgba(123,216,143,0.45)] px-3 py-1.5 font-ui text-[11px] text-[#7BD88F]"
                      >
                        موافق
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecision(feed[0], "reject")}
                        className="cursor-pointer rounded-[10px] border border-[rgba(226,125,125,0.45)] px-3 py-1.5 font-ui text-[11px] text-[#E27D7D]"
                      >
                        ارفض
                      </button>
                    </>
                  ) : (
                    <StatusPill status={feed[0].status} />
                  )}
                </div>
              </>
            ) : (
              <Empty>مفيش كرييتف فيد.</Empty>
            )}
          </Card>

          <Card>
            <SectionTitle hint="ستوري ٩:١٦">شكل الستوري على الموبايل</SectionTitle>
            {story[0] ? (
              <>
                <StoryCreativePreview item={story[0]} />
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <CopyButton text={`${story[0].caption}\n\n${(story[0].hashtags ?? []).join(" ")}`} label="انسخ الكابشن" />
                  {story[0].status === "pending_approval" ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onDecision(story[0], "approve")}
                        className="cursor-pointer rounded-[10px] border border-[rgba(123,216,143,0.45)] px-3 py-1.5 font-ui text-[11px] text-[#7BD88F]"
                      >
                        موافق
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecision(story[0], "reject")}
                        className="cursor-pointer rounded-[10px] border border-[rgba(226,125,125,0.45)] px-3 py-1.5 font-ui text-[11px] text-[#E27D7D]"
                      >
                        ارفض
                      </button>
                    </>
                  ) : (
                    <StatusPill status={story[0].status} />
                  )}
                </div>
              </>
            ) : (
              <Empty>مفيش كرييتف ستوري.</Empty>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Campaign tab                                                        */
/* ------------------------------------------------------------------ */

function CampaignTab({
  editions,
  queue,
  busy,
  onDraft,
}: {
  editions: EditionOption[];
  queue: QueuePayload | null;
  busy: string | null;
  token: string;
  onDraft: (slug: string, budget: number, ageMin: number, ageMax: number) => Promise<void>;
}) {
  const [slug, setSlug] = useState("");
  const [budget, setBudget] = useState("150");
  const [cpa, setCpa] = useState("");
  const [launchNote, setLaunchNote] = useState<string | null>(null);
  const campaigns = queue?.campaigns ?? [];
  const latest = campaigns[0];
  const feed = (queue?.creatives ?? []).filter((c) => c.kind === "creative_feed")[0];
  const story = (queue?.creatives ?? []).filter((c) => c.kind === "creative_story")[0];

  const rate = latest?.economics?.deliveryRate ?? null;
  const budgetMinor = latest?.adSet?.dailyBudgetMinor ?? 0;
  const cpaValue = Number(cpa);
  const ordersAtCpa =
    Number.isFinite(cpaValue) && cpaValue > 0 ? Math.floor(budgetMinor / 100 / cpaValue) : null;
  const deliveredAtRate =
    ordersAtCpa !== null && rate !== null ? Math.round(ordersAtCpa * (rate / 100) * 10) / 10 : null;

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle hint="مسودة بس — مفيش أي اتصال بميتا">حملة إعلانية</SectionTitle>
        <div className="grid gap-2 md:grid-cols-4">
          <select
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            className="min-w-0 rounded-[10px] border border-[rgba(255,255,255,0.12)] bg-[#0B0F18] px-3 py-2 font-ui text-[12px] text-[#F2EDE3] md:col-span-2"
          >
            <option value="">اختار منتج…</option>
            {editions.map((edition) => (
              <option key={edition.slug} value={edition.slug}>
                {edition.title}
              </option>
            ))}
          </select>
          <input
            value={budget}
            onChange={(event) => setBudget(event.target.value)}
            inputMode="numeric"
            placeholder="ميزانية يومية ج.م"
            className="rounded-[10px] border border-[rgba(255,255,255,0.12)] bg-[#0B0F18] px-3 py-2 font-ui text-[12px] text-[#F2EDE3]"
          />
          <button
            type="button"
            disabled={!slug}
            onClick={() => void onDraft(slug, Number(budget), 24, 45)}
            className="midad-gold-btn cursor-pointer px-4 py-2 font-ui text-[11px] font-bold disabled:opacity-50"
          >
            اعمل مسودة حملة
          </button>
        </div>
        <p className="mt-2 font-ui text-[10px] leading-4 text-[#8A93A5]">
          الهدف: مبيعات · الجمهور: مصر، ٢٤-٤٥، Broad · المواضع: فيد + ستوري + ريلز · الميزانية بالجنيه.
        </p>
      </Card>

      {!latest ? (
        <Empty>مفيش حملة لسه — اختار منتج وميزانية واعمل مسودة.</Empty>
      ) : (
        <>
          <Card>
            <SectionTitle hint={`مسودة · ${latest.status === "draft" ? "مستنية موافقتك" : latest.status}`}>
              تفاصيل الحملة
            </SectionTitle>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="الميزانية اليومية" value={egp(latest.adSet?.dailyBudgetMinor ?? 0)} />
              <Stat label="نسبة التسليم الحالية" value={rate !== null ? `${rate}%` : "—"} unavailable={rate === null ? "مفيش أوردرات مقفولة كفاية" : undefined} />
              <Stat label="متوسط قيمة الأوردر" value={egp(latest.economics?.aovMinor ?? null)} />
              <Stat
                label="نقطة التعادل لكل أوردر"
                value=""
                unavailable={latest.economics?.breakEvenCostPerOrder?.missing ?? "غير متاح"}
              />
            </div>
            <div className="mt-3 rounded-[12px] bg-[#0B0F18] p-3">
              <p className="font-ui text-[10px] text-[#8A93A5]">النص الأساسي (Primary text)</p>
              <p className="mt-1 whitespace-pre-line font-ui text-[12px] leading-6 text-[#F2EDE3]">
                {latest.primaryText}
              </p>
              <p className="mt-2 font-ui text-[10px] text-[#8A93A5]">العنوان: {latest.headline}</p>
            </div>

            <div className="mt-3">
              <p className="mb-2 font-ui text-[11px] text-[#C9C3B6]">معاينة الإعلان زي ما بيظهر</p>
              <div className="flex flex-wrap items-start gap-4">
                {feed ? <FeedCreativePreview item={feed} /> : null}
                {story ? <StoryCreativePreview item={story} /> : null}
              </div>
            </div>
          </Card>

          <Card>
            <SectionTitle hint="قبل أي ميزانية">اقتصاديات الحملة</SectionTitle>
            <div className="space-y-2">
              {latest.economics?.supportsBudget ? (
                <p className="font-ui text-[11px] text-[#7BD88F]">
                  الأرقام الحالية تسمح بتجربة ميزانية صغيرة، بشرط متابعة نسبة التسليم.
                </p>
              ) : (
                <p className="font-ui text-[11px] leading-5 text-[#E8C766]">
                  الأرقام الحالية مش كفاية تدعم ميزانية إعلان. لازم نسبة تسليم حقيقية الأول.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={cpa}
                  onChange={(event) => setCpa(event.target.value)}
                  inputMode="numeric"
                  placeholder="تكلفة متوقعة للأوردر (ج.م) — اختياري"
                  className="min-w-0 flex-1 rounded-[10px] border border-[rgba(255,255,255,0.12)] bg-[#0B0F18] px-3 py-2 font-ui text-[12px] text-[#F2EDE3]"
                />
                <span className="font-ui text-[11px] text-[#8A93A5]">
                  {ordersAtCpa !== null
                    ? `${ordersAtCpa} أوردر في اليوم`
                    : "غير متاح — محتاج تكلفة متوقعة للأوردر"}
                </span>
              </div>
              <p className="font-ui text-[11px] text-[#8A93A5]">
                {deliveredAtRate !== null
                  ? `عند نسبة تسليم ${rate}%: ${deliveredAtRate} أوردر متسلّم في اليوم`
                  : "عدد الأوردرات المتسلّمة غير متاح لحد ما نسبة التسليم تتحسب"}
              </p>
              <p className="font-ui text-[10px] leading-5 text-[#6F7789]">
                الربح لكل أوردر غير متاح: محتاج تكلفة شراء المنتج من المورد.
              </p>
            </div>
          </Card>

          <Card>
            <SectionTitle hint="مفيش أي API بيتنادى">الإطلاق</SectionTitle>
            <ul className="space-y-1">
              {(latest.blockers ?? []).map((blocker) => (
                <li key={blocker} className="flex items-start gap-2 font-ui text-[11px] leading-5 text-[#F0C9C9]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E27D7D]" />
                  {blocker}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() =>
                setLaunchNote(
                  `مش هينفع تشغّل الحملة دلوقتي. الناقص: ${(latest.blockers ?? []).join(" · ") || "حساب إعلانات مربوط ووسيلة دفع"}. الاستوديو مش بيتصل بميتا ولا بيصرف.`
                )
              }
              className="mt-3 cursor-pointer rounded-[10px] border border-[rgba(255,255,255,0.12)] bg-[#131A28] px-4 py-2 font-ui text-[11px] text-[#C9C3B6]"
            >
              جرّب الإطلاق
            </button>
            {launchNote ? (
              <p className="mt-2 rounded-[10px] border border-[rgba(232,199,102,0.35)] bg-[rgba(232,199,102,0.08)] px-3 py-2 font-ui text-[11px] leading-5 text-[#E8C766]">
                {launchNote}
              </p>
            ) : null}
          </Card>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Academy tab                                                         */
/* ------------------------------------------------------------------ */

function AcademyTab({ scripts }: { scripts: AcademyScript[] }) {
  const groups = useMemo(() => {
    const map = new Map<string, AcademyScript[]>();
    for (const script of scripts) {
      const list = map.get(script.group) ?? [];
      list.push(script);
      map.set(script.group, list);
    }
    return [...map.entries()];
  }, [scripts]);

  if (scripts.length === 0) return <Empty>بيتم تحميل النصوص…</Empty>;

  return (
    <div className="space-y-4">
      {groups.map(([group, items]) => (
        <Card key={group}>
          <SectionTitle hint={`${items.length} نص`}>{group}</SectionTitle>
          <div className="space-y-3">
            {items.map((script) => (
              <div key={script.id} className="rounded-[12px] bg-[#0B0F18] p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-ui text-[11px] font-semibold text-[#F2EDE3]">{script.title}</p>
                  <CopyButton text={script.body} />
                </div>
                <p className="mt-2 whitespace-pre-line font-ui text-[11px] leading-6 text-[#B9B2A5]">
                  {script.body}
                </p>
              </div>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Learning tab                                                        */
/* ------------------------------------------------------------------ */

function LearningTab({
  data,
  busy,
  onRun,
}: {
  data: LearningPayload | null;
  busy: string | null;
  onRun: () => void;
}) {
  if (!data) return <Empty>بيتم قراءة الأوردرات…</Empty>;
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <SectionTitle hint={`آخر قراءة ${cairoDate(data.generatedAt)}`}>حلقة التعلّم</SectionTitle>
            <p className="font-ui text-[11px] leading-5 text-[#8A93A5]">
              بتقرأ أوردراتك الحقيقية وتطلع مقترحات. مش بتغيّر سعر، مش بتوقف منتج، مش بتبعت رسالة.
            </p>
          </div>
          <button
            type="button"
            onClick={onRun}
            className="midad-gold-btn inline-flex cursor-pointer items-center gap-1.5 px-4 py-2 font-ui text-[11px] font-bold"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy === "learning" ? "animate-spin" : ""}`} />
            شغّل قراءة جديدة
          </button>
        </div>
      </Card>

      <div className="space-y-3">
        {data.proposals.map((proposal) => (
          <Card key={proposal.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-ui text-[12px] font-semibold text-[#F2EDE3]">{proposal.title}</p>
              <span className="rounded-full border border-[rgba(212,175,55,0.35)] px-2 py-0.5 font-ui text-[9px] text-[#E8C766]">
                ثقة: {proposal.confidence === "high" ? "عالية" : proposal.confidence === "medium" ? "متوسطة" : "منخفضة"}
              </span>
            </div>
            <p className="mt-2 font-ui text-[11px] leading-6 text-[#B9B2A5]">{proposal.why}</p>
            {proposal.evidence?.length ? (
              <div className="mt-2 flex flex-wrap gap-1">
                {proposal.evidence.map((line) => (
                  <span key={line} className="rounded-full bg-[#131A28] px-2 py-0.5 font-ui text-[9px] text-[#8A93A5]">
                    {line}
                  </span>
                ))}
              </div>
            ) : null}
            <p className="mt-2 font-ui text-[10px] text-[#6F7789]">{proposal.action}</p>
          </Card>
        ))}
      </div>

      <p className="font-ui text-[10px] leading-5 text-[#6F7789]">{data.never}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Approvals inbox                                                     */
/* ------------------------------------------------------------------ */

function InboxTab({
  data,
  busy,
  onDecision,
  onOpen,
}: {
  data: InboxPayload | null;
  busy: string | null;
  onDecision: (item: InboxItem, decision: "approve" | "reject") => void;
  onOpen: (href: string) => void;
}) {
  if (!data) return <Empty>بيتم تحميل اللي مستني موافقتك…</Empty>;
  if (data.items.length === 0) {
    return <Empty>مفيش حاجة مستنية موافقتك دلوقتي.</Empty>;
  }
  return (
    <div className="space-y-3">
      {data.items.map((item) => (
        <Card key={`${item.kind}-${item.id}`}>
          <div className="flex items-start gap-3">
            {item.imageUrl ? (
              <img src={item.imageUrl} alt="" className="h-14 w-14 shrink-0 rounded-[10px] object-cover" />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="font-ui text-[12px] font-semibold leading-5 text-[#F2EDE3]">{item.title}</p>
              <p className="mt-1 font-ui text-[10px] leading-4 text-[#8A93A5]">{item.why}</p>
              <p className="mt-1 font-ui text-[10px] text-[#6F7789]">
                {cairoDate(item.createdAt)}
                {item.amountMinor ? ` · ${egp(item.amountMinor)}` : ""}
                {item.priceMinor ? ` · السعر ${egp(item.priceMinor)}` : ""}
              </p>
              {item.kind === "product" ? (
                <div className="mt-2 rounded-[10px] bg-[#0B0F18] p-2">
                  {item.description ? (
                    <p className="font-ui text-[10px] leading-5 text-[#B9B2A5]">{item.description}</p>
                  ) : null}
                  <p className="mt-1 font-ui text-[9px] text-[#8A93A5]">
                    {item.itemsCount ?? 0} عنصر · {item.assetsCount ?? 0} ملف ·{" "}
                    {item.hasCover ? "فيه غلاف" : "مفيش غلاف"}
                  </p>
                </div>
              ) : null}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {item.canDecide === false ? (
              <button
                type="button"
                onClick={() => onOpen(item.href ?? "/app/products")}
                className="midad-gold-btn cursor-pointer px-4 py-1.5 font-ui text-[11px] font-bold"
              >
                افتح صفحة النشر
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy === `inbox-${item.id}`}
                  onClick={() => onDecision(item, "approve")}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[10px] border border-[rgba(123,216,143,0.45)] px-3 py-1.5 font-ui text-[11px] text-[#7BD88F] disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" /> موافق
                </button>
                <button
                  type="button"
                  disabled={busy === `inbox-${item.id}`}
                  onClick={() => onDecision(item, "reject")}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[10px] border border-[rgba(226,125,125,0.45)] px-3 py-1.5 font-ui text-[11px] text-[#E27D7D] disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" /> ارفض
                </button>
              </>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}
