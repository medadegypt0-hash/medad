import { useCallback, useEffect, useState } from "react";
import { AlertOctagon, ArrowLeft, ArrowRight, ShieldAlert, Sparkles } from "lucide-react";
import { PRODUCT_TYPE_META, STATUS_LABELS, type Product } from "../../shared/types";
import { formatDisplayPrice } from "../../shared/money";
import { ColdStartLoader } from "../ColdStartLoader";

interface ManagerState {
  mode: "OFF" | "ASSISTED" | "AUTO";
  killSwitch: boolean;
  killReason?: string;
  spendLimitMinor: number;
  spentTodayMinor: number;
  dailyCostCapUSD: number;
  aiCostTodayUSD: number;
  consecutiveFailures: number;
  ownerAlert?: string;
}

interface ManagerAction {
  id: string;
  specialist: string;
  action: string;
  reason: string;
  costUSD: number;
  result: string;
  status: string;
  createdAt: string;
}

interface PendingApproval {
  kind: string;
  id: string;
  title: string;
  reason: string;
  href: string;
}

interface TodayViewProps {
  lang: "ar" | "en";
  token: string;
  credentialsMissing: boolean;
  loading: boolean;
  error: string | null;
  summary: {
    counts: {
      productsTotal: number;
      drafts: number;
      ready: number;
      published: number;
      waitingOrders: number;
    };
    dailyDecision: string;
    dailyActionHref: string;
    recentProducts: Product[];
  } | null;
  onRetry: () => void;
  onNavigate: (path: string) => void;
  onOpenAssistant: () => void;
}

export function TodayView({
  lang,
  token,
  credentialsMissing,
  loading,
  error,
  summary,
  onRetry,
  onNavigate,
  onOpenAssistant,
}: TodayViewProps) {
  const [mgrState, setMgrState] = useState<ManagerState | null>(null);
  const [actions, setActions] = useState<ManagerAction[]>([]);
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const [realSales, setRealSales] = useState<{ paidOrdersCount: number; grossEGPMinor: number }>({
    paidOrdersCount: 0,
    grossEGPMinor: 0,
  });
  const [mgrBusy, setMgrBusy] = useState(false);
  const [mgrMsg, setMgrMsg] = useState<string | null>(null);
  const [spendInput, setSpendInput] = useState("");

  const loadManager = useCallback(async () => {
    if (!token) return;
    try {
      const resp = await fetch("/api/manager/actions", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        setMgrState(data.state || null);
        if (typeof data.state?.spendLimitMinor === "number") {
          setSpendInput(String(Math.round(data.state.spendLimitMinor / 100)));
        }
        setActions(data.actions || []);
        setApprovals(data.pendingApprovals || []);
        if (data.realSales) setRealSales(data.realSales);
      } else {
        setMgrMsg(`تعذر تحميل حالة مدير المبيعات (HTTP ${resp.status}).`);
      }
    } catch {
      setMgrMsg("تعذر الاتصال بواجهة مدير المبيعات حالياً.");
    }
  }, [token]);

  useEffect(() => {
    void loadManager();
  }, [loadManager]);

  const toggleKill = async (active: boolean) => {
    if (!token) return;
    setMgrBusy(true);
    setMgrMsg(null);
    try {
      const resp = await fetch("/api/manager/kill", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ active, reason: active ? "إيقاف يدوي من المالك" : undefined }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.state) {
        setMgrState(data.state);
        setMgrMsg(active ? "تم تفعيل «إيقاف الكل» على السيرفر." : "تم رفع الإيقاف.");
        await loadManager();
      } else {
        setMgrMsg(data.error || `تعذر تحديث حالة الإيقاف (HTTP ${resp.status}).`);
      }
    } catch {
      setMgrMsg("تعذر الاتصال بالخادم لتحديث حالة الإيقاف.");
    } finally {
      setMgrBusy(false);
    }
  };

  const changeMode = async (mode: "OFF" | "ASSISTED" | "AUTO") => {
    if (!token) return;
    setMgrBusy(true);
    setMgrMsg(null);
    try {
      const resp = await fetch("/api/manager/mode", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.state) {
        setMgrState(data.state);
        setMgrMsg(`تم ضبط وضع مدير المبيعات على: ${mode}`);
      } else {
        setMgrMsg(data.error || `تعذر تغيير الوضع (HTTP ${resp.status}).`);
      }
    } catch {
      setMgrMsg("تعذر الاتصال بالخادم لتغيير الوضع.");
    } finally {
      setMgrBusy(false);
    }
  };

  const saveSpendLimit = async () => {
    if (!token) return;
    const egp = Number(spendInput);
    if (!Number.isFinite(egp) || egp < 0) {
      setMgrMsg("أدخل مبلغاً صحيحاً بالجنيه.");
      return;
    }
    setMgrBusy(true);
    setMgrMsg(null);
    try {
      const resp = await fetch("/api/manager/spend-limit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ spendLimitMinor: Math.round(egp * 100) }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.state) {
        setMgrState(data.state);
        setMgrMsg(`تم حفظ حد الإنفاق: ${egp} ج.م`);
      } else {
        setMgrMsg(data.error || `تعذر حفظ حد الإنفاق (HTTP ${resp.status}).`);
      }
    } catch {
      setMgrMsg("تعذر الاتصال بالخادم لحفظ حد الإنفاق.");
    } finally {
      setMgrBusy(false);
    }
  };

  if (loading) {
    return <ColdStartLoader lang={lang} onRetry={onRetry} />;
  }

  const counts = summary?.counts ?? {
    productsTotal: 0,
    drafts: 0,
    ready: 0,
    published: 0,
    waitingOrders: 0,
  };

  return (
    <div className="space-y-8">
      {error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {error}
        </div>
      )}

      {/* AI Sales Manager Control Bar & Global Kill Switch */}
      <section className="midad-card border-[rgba(212,175,55,0.28)] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-ui text-[11px] tracking-[0.12em] text-[#D4AF37]">
              {lang === "ar" ? "مدير المبيعات الذكي" : "AI Sales Manager"}
            </p>
            <h2 className="mt-1 font-display text-[22px] font-bold text-[#F2EDE3]">
              {mgrState?.killSwitch
                ? lang === "ar"
                  ? "النظام متوقف حالياً (إيقاف الكل مفعّل)"
                  : "All Automated Actions Stopped"
                : lang === "ar"
                  ? `الوضع الحالي: ${mgrState?.mode || "ASSISTED"}`
                  : `Mode: ${mgrState?.mode || "ASSISTED"}`}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#0F1420] p-1">
              {(["OFF", "ASSISTED", "AUTO"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={mgrBusy}
                  onClick={() => void changeMode(m)}
                  className={`cursor-pointer rounded-[8px] px-3 py-1.5 font-ui text-[11px] font-semibold transition-colors ${
                    (mgrState?.mode || "ASSISTED") === m
                      ? "bg-[#D4AF37] text-[#070A12]"
                      : "text-[#8A93A5] hover:text-[#F2EDE3]"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            {mgrState?.killSwitch ? (
              <button
                type="button"
                disabled={mgrBusy}
                onClick={() => void toggleKill(false)}
                className="midad-gold-btn cursor-pointer px-4 py-2 font-ui text-[12px] font-semibold"
              >
                {lang === "ar" ? "استئناف التشغيل" : "Resume"}
              </button>
            ) : (
              <button
                type="button"
                disabled={mgrBusy}
                onClick={() => void toggleKill(true)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border border-[#E05C5C] bg-[#3A161A] px-5 py-2 font-ui text-[12px] font-bold text-[#FFE3E3] hover:bg-[#521D22]"
              >
                <AlertOctagon className="h-4 w-4" />
                <span>{lang === "ar" ? "إيقاف الكل" : "Stop All"}</span>
              </button>
            )}
          </div>
        </div>

        {mgrState?.ownerAlert && (
          <div className="flex items-start gap-2 rounded-[8px] border border-[#E05C5C]/60 bg-[#2A1317] px-4 py-3 text-[12px] text-[#FFD9D9]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{mgrState.ownerAlert}</span>
          </div>
        )}
        {mgrMsg && (
          <p className="text-[12px] text-[#D4AF37]">{mgrMsg}</p>
        )}

        <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-4">
          <div className="rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#0F1420] p-4">
            <p className="font-ui text-[11px] text-[#8A93A5]">
              {lang === "ar" ? "المبيعات الحقيقية المدفوعة" : "Real Paid Sales"}
            </p>
            <p className="mt-1 tabular-nums font-display text-[22px] font-bold text-[#D4AF37]">
              {formatDisplayPrice(realSales.grossEGPMinor, "EGP", lang)}
            </p>
            <p className="text-[11px] text-[#8A93A5]">
              {realSales.paidOrdersCount} {lang === "ar" ? "طلب مدفوع" : "paid orders"}
            </p>
          </div>
          <div className="rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#0F1420] p-4">
            <p className="font-ui text-[11px] text-[#8A93A5]">
              {lang === "ar" ? "تكلفة الذكاء الاصطناعي اليوم" : "AI Cost Today"}
            </p>
            <p className="mt-1 tabular-nums font-display text-[22px] font-bold text-[#F2EDE3]">
              ${(mgrState?.aiCostTodayUSD ?? 0).toFixed(4)}
            </p>
            <p className="text-[11px] text-[#8A93A5]">
              {lang === "ar"
                ? `السقف: $${(mgrState?.dailyCostCapUSD ?? 1).toFixed(2)}`
                : `Cap: $${(mgrState?.dailyCostCapUSD ?? 1).toFixed(2)}`}
            </p>
          </div>
          <div className="rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#0F1420] p-4">
            <p className="font-ui text-[11px] text-[#8A93A5]">
              {lang === "ar" ? "حد الإنفاق المسموح" : "Spend Limit"}
            </p>
            <p className="mt-1 tabular-nums font-display text-[22px] font-bold text-[#F2EDE3]">
              {formatDisplayPrice(mgrState?.spendLimitMinor ?? 0, "EGP", lang)}
            </p>
            <div className="mt-2 flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                value={spendInput}
                onChange={(e) => setSpendInput(e.target.value)}
                placeholder="ج.م"
                className="min-h-[34px] w-24 rounded-[8px] border border-[rgba(212,175,55,0.22)] bg-[#070A12] px-2 text-[12px] text-[#F2EDE3] tabular-nums"
              />
              <button
                type="button"
                disabled={mgrBusy}
                onClick={() => void saveSpendLimit()}
                className="min-h-[34px] cursor-pointer rounded-[8px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-2.5 font-ui text-[11px] text-[#D4AF37]"
              >
                {lang === "ar" ? "حفظ" : "Save"}
              </button>
            </div>
          </div>
          <div className="rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#0F1420] p-4">
            <p className="font-ui text-[11px] text-[#8A93A5]">
              {lang === "ar" ? "بانتظار موافقتك" : "Needs Approval"}
            </p>
            <p className="mt-1 tabular-nums font-display text-[22px] font-bold text-[#E8C766]">
              {approvals.length}
            </p>
            <p className="text-[11px] text-[#8A93A5]">
              {credentialsMissing ? "Firestore غير متصل" : lang === "ar" ? "محدّث" : "Live"}
            </p>
          </div>
        </div>
      </section>

      {/* Needs Owner Approval */}
      {approvals.length > 0 && (
        <section className="space-y-3">
          <h2 className="midad-section-heading text-[20px]">
            {lang === "ar" ? "قرارات تنتظر موافقة المالك" : "Awaiting Owner Approval"}
          </h2>
          <div className="divide-y divide-[rgba(255,255,255,0.06)] midad-card overflow-hidden">
            {approvals.map((ap) => (
              <div key={`${ap.kind}-${ap.id}`} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <p className="text-[14px] font-semibold text-[#F2EDE3]">{ap.title}</p>
                  <p className="mt-0.5 text-[12px] text-[#8A93A5]">{ap.reason}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(ap.href)}
                  className="cursor-pointer rounded-[8px] border border-[rgba(212,175,55,0.3)] bg-[#131A28] px-3.5 py-1.5 font-ui text-[11px] text-[#D4AF37] hover:border-[#D4AF37]"
                >
                  {lang === "ar" ? "مراجعة" : "Review"}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* What the AI did today */}
      <section className="space-y-3">
        <h2 className="midad-section-heading text-[20px]">
          {lang === "ar" ? "سجل قرارات مدير المبيعات اليوم" : "AI Sales Manager Activity"}
        </h2>
        {actions.length === 0 ? (
          <div className="midad-card p-5 text-[13px] text-[#8A93A5]">
            {lang === "ar"
              ? "لا توجد عمليات مسجّلة اليوم بعد."
              : "No AI manager actions logged today yet."}
          </div>
        ) : (
          <div className="divide-y divide-[rgba(255,255,255,0.06)] midad-card overflow-hidden">
            {actions.slice(0, 10).map((act) => (
              <div key={act.id} className="px-5 py-4 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[#F2EDE3]">{act.action}</span>
                  <span className="tabular-nums text-[11px] text-[#8A93A5]">
                    {act.status} · ${Number(act.costUSD || 0).toFixed(4)}
                  </span>
                </div>
                <p className="text-[12px] text-[#C9C3B6]">{act.result}</p>
                <p className="text-[11px] text-[#8A93A5]">{act.reason}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* One decision for the day */}
      <section className="midad-panel-2 flex flex-col justify-between gap-6 p-6 md:flex-row md:items-center md:p-8">
        <div>
          <p className="font-ui text-[11px] tracking-[0.12em] text-[#D4AF37]">
            {lang === "ar" ? "قرار اليوم الواحد" : "Today's Focus"}
          </p>
          <h1 className="mt-2 font-display text-[26px] font-bold text-[#F2EDE3] md:text-[32px]">
            {summary?.dailyDecision ||
              (lang === "ar"
                ? "ابدأ بإنشاء منتجك الرقمي الأول في الاستوديو."
                : "Start creating your first digital product in the Studio.")}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {summary?.dailyActionHref && !summary.dailyActionHref.startsWith("/app/make/new") ? (
            <button
              type="button"
              onClick={() => onNavigate(summary.dailyActionHref)}
              className="midad-gold-btn inline-flex min-h-[44px] cursor-pointer items-center gap-2 px-6 font-ui text-[12px] font-semibold whitespace-nowrap"
            >
              <span>{lang === "ar" ? "تنفيذ القرار" : "Take Action"}</span>
              {lang === "ar" ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
            </button>
          ) : (
            <a
              href="https://amun-1.onrender.com/app/studio-v2"
              target="_blank"
              rel="noreferrer"
              className="midad-gold-btn inline-flex min-h-[44px] items-center gap-2 px-6 font-ui text-[12px] font-semibold whitespace-nowrap"
            >
              <span>{lang === "ar" ? "فتح مصنع أمون" : "Open Amun Studio"}</span>
              {lang === "ar" ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
            </a>
          )}
          <button
            type="button"
            onClick={onOpenAssistant}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.24)] bg-[#0F1420] px-5 font-ui text-[12px] text-[#C9C3B6] hover:border-[#D4AF37] hover:text-[#F2EDE3] whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4 text-[#D4AF37]" />
            <span>{lang === "ar" ? "المساعد" : "Copilot"}</span>
          </button>
        </div>
      </section>

      {/* Three numbers */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="midad-card p-6">
          <p className="font-ui text-[11px] text-[#8A93A5]">
            {lang === "ar" ? "إجمالي المنتجات" : "Total Products"}
          </p>
          <p className="mt-2 tabular-nums font-display text-[36px] font-bold text-[#F2EDE3]">
            {counts.productsTotal}
          </p>
        </div>
        <div className="midad-card p-6">
          <p className="font-ui text-[11px] text-[#8A93A5]">
            {lang === "ar" ? "إصدارات منشورة" : "Published Editions"}
          </p>
          <p className="mt-2 tabular-nums font-display text-[36px] font-bold text-[#D4AF37]">
            {counts.published}
          </p>
        </div>
        <div className="midad-card p-6">
          <p className="font-ui text-[11px] text-[#8A93A5]">
            {lang === "ar" ? "قيد الانتظار (طلبات / جاهز)" : "Waiting (Orders / Ready)"}
          </p>
          <p className="mt-2 tabular-nums font-display text-[36px] font-bold text-[#F2EDE3]">
            {counts.waitingOrders + counts.ready}
          </p>
        </div>
      </section>

      {/* What is waiting */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="midad-section-heading text-[20px]">
            {lang === "ar" ? "الأعمال الجارية" : "In Progress"}
          </h2>
          <button
            type="button"
            onClick={() => onNavigate("/app/products")}
            className="cursor-pointer font-ui text-[12px] text-[#D4AF37] hover:text-[#E8C766]"
          >
            {lang === "ar" ? "عرض الكل" : "View All"}
          </button>
        </div>

        {(summary?.recentProducts ?? []).length === 0 ? (
          <div className="midad-card p-6 text-[13px] text-[#C9C3B6]">
            {lang === "ar"
              ? "لا توجد مسودات بعد. افتح مصنع أمون لإنشاء أول منتج."
              : "No products yet. Open Amun Studio to create your first product."}
          </div>
        ) : (
          <div className="divide-y divide-[rgba(255,255,255,0.06)] midad-card overflow-hidden">
            {summary!.recentProducts.map((p) => {
              const typeMeta = PRODUCT_TYPE_META[p.physical ? "physical" : p.type] || PRODUCT_TYPE_META.physical;
              const statusMeta = STATUS_LABELS[p.status];
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                >
                  <div>
                    <h3 className="font-display text-[17px] font-bold text-[#F2EDE3]">
                      {p.title}
                    </h3>
                    <p className="mt-0.5 text-[12px] text-[#8A93A5]">
                      <span>{lang === "ar" ? typeMeta.labelAr : typeMeta.labelEn}</span>
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span>{lang === "ar" ? statusMeta.ar : statusMeta.en}</span>
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span className="tabular-nums text-[#D4AF37]">
                        {formatDisplayPrice(p.priceEGPMinor || 0, "EGP", lang)}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/app/make/${p.id}`)}
                      className="cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-3.5 py-2 font-ui text-[11px] text-[#F2EDE3] hover:border-[#D4AF37]"
                    >
                      {lang === "ar" ? "تحرير" : "Edit"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/app/prepare/${p.id}`)}
                      className="cursor-pointer rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#0F1420] px-3.5 py-2 font-ui text-[11px] text-[#C9C3B6] hover:text-[#D4AF37]"
                    >
                      {lang === "ar" ? "النشر" : "Prepare"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
