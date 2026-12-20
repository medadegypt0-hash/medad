import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Link2, X } from "lucide-react";
import { formatMinor } from "../../shared/money";
import { ORDER_STATUS_LABELS, type Order, type OrderStatus } from "../../shared/types";
import { apiListOrders, apiOrderAction } from "../../lib/api";
import { ColdStartLoader } from "../ColdStartLoader";

interface OrdersQueueViewProps {
  lang: "ar" | "en";
  token: string;
  credentialsMissing: boolean;
}

const FILTER_STATUSES: Array<OrderStatus | "all"> = [
  "all",
  "pending_review",
  "awaiting_transfer",
  "paid",
  "delivered",
  "rejected",
  "refunded",
];

function formatAge(iso: string): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 60) return `${diffMin} د`;
  const h = Math.floor(diffMin / 60);
  if (h < 24) return `${h} س`;
  return `${Math.floor(h / 24)} ي`;
}

export function OrdersQueueView({
  lang,
  token,
  credentialsMissing,
}: OrdersQueueViewProps) {
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "all">("all");
  const [orders, setOrders] = useState<Order[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [whatsappReady, setWhatsappReady] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadOrders = useCallback(
    async (status: string, cursor = "", append = false) => {
      if (!token || credentialsMissing) {
        setLoading(false);
        return;
      }
      setLoading(!append);
      setError(null);
      try {
        const res = await apiListOrders(token, status, cursor);
        setOrders((prev) => (append ? [...prev, ...res.orders] : res.orders));
        setCounts(res.counts);
        setNextCursor(res.nextCursor);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load orders");
      } finally {
        setLoading(false);
      }
    },
    [token, credentialsMissing]
  );

  useEffect(() => {
    void loadOrders(statusFilter);
  }, [statusFilter, loadOrders]);

  const runAction = async (
    order: Order,
    action: "approve" | "request-proof" | "reject" | "deliver" | "refund" | "reissue-link",
    body: Record<string, unknown> = {}
  ) => {
    setBusyCode(order.code);
    setError(null);
    setWhatsappReady(null);
    try {
      const res = await apiOrderAction(token, order.code, action, body);
      if (res.order) {
        setOrders((prev) => prev.map((o) => (o.code === order.code ? res.order! : o)));
        setSelected(res.order);
      } else if (res.downloadUrl) {
        setSelected((s) => (s && s.code === order.code ? { ...s, downloadUrl: res.downloadUrl } : s));
      }
      if (res.whatsappText) setWhatsappReady(res.whatsappText);
      if (action === "reject") setRejectReason("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyCode(null);
    }
  };

  if (loading) return <ColdStartLoader lang={lang} onRetry={() => void loadOrders(statusFilter)} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="midad-section-heading text-[22px]">
          {lang === "ar" ? "إدارة الطلبات" : "Orders Queue"}
        </h1>
      </div>

      {error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {error}
        </div>
      )}

      {/* Status filter chips with live counts */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
        {FILTER_STATUSES.map((st) => {
          const active = statusFilter === st;
          const label =
            st === "all"
              ? lang === "ar"
                ? "الكل"
                : "All"
              : lang === "ar"
                ? ORDER_STATUS_LABELS[st].ar
                : ORDER_STATUS_LABELS[st].en;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-[999px] border px-4 py-1.5 font-ui text-[11px] whitespace-nowrap shrink-0 ${
                active
                  ? "border-[#D4AF37] bg-[#D4AF37] text-[#070A12] font-semibold"
                  : "border-[rgba(255,255,255,0.08)] bg-[#0F1420] text-[#C9C3B6]"
              }`}
            >
              <span>{label}</span>
              <span className="tabular-nums opacity-80">{counts[st] ?? 0}</span>
            </button>
          );
        })}
      </div>

      {orders.length === 0 ? (
        <div className="midad-card p-8 text-center text-[13px] text-[#C9C3B6]">
          لا توجد طلبات في هذه الحالة حالياً.
        </div>
      ) : (
        <div className="midad-card divide-y divide-[rgba(255,255,255,0.06)] overflow-hidden">
          {orders.map((ord) => {
            const st = ORDER_STATUS_LABELS[ord.status]?.ar || ord.status;
            return (
              <div
                key={ord.code}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
              >
                <button
                  type="button"
                  onClick={() => setSelected(ord)}
                  className="cursor-pointer text-start"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <span className="tabular-nums font-ui font-semibold text-[#D4AF37]">
                      {ord.code}
                    </span>
                    <span className="text-[#8A93A5]">·</span>
                    <span className="text-[#F2EDE3] font-semibold">{ord.customerName}</span>
                    <span className="text-[#8A93A5]">·</span>
                    <span className="tabular-nums text-[#8A93A5]">{ord.customerContact}</span>
                  </div>
                  <div className="mt-1 text-[12px] text-[#C9C3B6]">
                    <span>{ord.items?.[0]?.title || ord.editionSlug}</span>
                    <span className="mx-2 text-[#8A93A5]">·</span>
                    <span className="tabular-nums font-semibold text-[#D4AF37]">
                      {formatMinor(ord.totalEGPMinor, "EGP")} ج.م
                    </span>
                    <span className="mx-2 text-[#8A93A5]">·</span>
                    <span>{st}</span>
                    <span className="mx-2 text-[#8A93A5]">·</span>
                    <span className="tabular-nums text-[#8A93A5]">
                      {formatAge(ord.createdAt)}
                    </span>
                  </div>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {(ord.status === "pending_review" || ord.status === "awaiting_transfer") && (
                    <button
                      type="button"
                      disabled={busyCode === ord.code}
                      onClick={() => void runAction(ord, "approve")}
                      className="midad-gold-btn cursor-pointer px-4 py-1.5 font-ui text-[11px] font-semibold"
                    >
                      تأكيد الدفع
                    </button>
                  )}
                  {ord.status === "paid" && (
                    <button
                      type="button"
                      disabled={busyCode === ord.code}
                      onClick={() => void runAction(ord, "deliver")}
                      className="midad-gold-btn cursor-pointer px-4 py-1.5 font-ui text-[11px] font-semibold"
                    >
                      تسليم
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelected(ord)}
                    className="cursor-pointer rounded-[10px] border border-[rgba(255,255,255,0.1)] bg-[#131A28] px-3 py-1.5 font-ui text-[11px] text-[#C9C3B6]"
                  >
                    التفاصيل
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {nextCursor && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => void loadOrders(statusFilter, nextCursor, true)}
            className="cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.3)] px-6 py-2 font-ui text-[12px] text-[#D4AF37]"
          >
            تحميل المزيد
          </button>
        </div>
      )}

      {/* Detail Drawer */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          style={{ backgroundColor: "rgba(7, 10, 18, 0.78)" }}
        >
          <div className="flex h-full w-full max-w-[480px] flex-col overflow-y-auto border-s border-[rgba(212,175,55,0.3)] bg-[#0F1420] p-6">
            <div className="flex items-center justify-between border-b border-[rgba(255,255,255,0.06)] pb-4">
              <div>
                <p className="tabular-nums font-ui text-[14px] font-semibold text-[#D4AF37]">
                  {selected.code}
                </p>
                <p className="text-[12px] text-[#8A93A5]">
                  {ORDER_STATUS_LABELS[selected.status]?.ar || selected.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelected(null);
                  setWhatsappReady(null);
                }}
                className="cursor-pointer p-1 text-[#8A93A5] hover:text-[#F2EDE3]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-5 text-[13px]">
              <div className="rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#131A28] p-4 space-y-1.5">
                <p className="text-[#F2EDE3] font-semibold">{selected.customerName}</p>
                <p className="tabular-nums text-[#C9C3B6]">{selected.customerContact}</p>
                <p className="text-[#C9C3B6]">{selected.items?.[0]?.title}</p>
                <p className="tabular-nums text-[16px] font-bold text-[#D4AF37]">
                  {formatMinor(selected.totalEGPMinor, "EGP")} ج.م
                </p>
              </div>

              {selected.receiptUrl && (
                <div>
                  <p className="mb-2 font-ui text-[11px] text-[#8A93A5]">إيصال التحويل</p>
                  <img
                    src={selected.receiptUrl}
                    alt="Receipt"
                    className="w-full rounded-[10px] border border-[rgba(212,175,55,0.22)] object-contain"
                  />
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-wrap gap-2">
                {(selected.status === "pending_review" ||
                  selected.status === "awaiting_transfer") && (
                  <>
                    <button
                      type="button"
                      onClick={() => void runAction(selected, "approve")}
                      className="midad-gold-btn cursor-pointer px-4 py-2 font-ui text-[11px] font-semibold"
                    >
                      تأكيد الدفع
                    </button>
                    <button
                      type="button"
                      onClick={() => void runAction(selected, "request-proof")}
                      className="cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.25)] px-3.5 py-2 font-ui text-[11px] text-[#F2EDE3]"
                    >
                      طلب إثبات
                    </button>
                  </>
                )}
                {(selected.status === "paid" || selected.status === "delivered") && (
                  <>
                    <button
                      type="button"
                      onClick={() => void runAction(selected, "deliver")}
                      className="midad-gold-btn cursor-pointer px-4 py-2 font-ui text-[11px] font-semibold"
                    >
                      تسليم
                    </button>
                    <button
                      type="button"
                      onClick={() => void runAction(selected, "reissue-link")}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-[rgba(212,175,55,0.28)] px-3.5 py-2 font-ui text-[11px] text-[#D4AF37]"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>تجديد الرابط</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void runAction(selected, "refund")}
                      className="cursor-pointer rounded-[10px] border border-[rgba(255,255,255,0.12)] px-3.5 py-2 font-ui text-[11px] text-[#C9C3B6]"
                    >
                      استرداد
                    </button>
                  </>
                )}
              </div>

              {/* Reject reason */}
              {selected.status !== "rejected" && selected.status !== "refunded" && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="سبب الرفض"
                    className="flex-1 rounded-[10px] border border-[rgba(255,255,255,0.1)] bg-[#070A12] px-3 py-2 text-[12px] text-[#F2EDE3]"
                  />
                  <button
                    type="button"
                    disabled={!rejectReason.trim()}
                    onClick={() =>
                      void runAction(selected, "reject", { reason: rejectReason.trim() })
                    }
                    className="cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.3)] px-4 py-2 font-ui text-[11px] text-[#E8C766] disabled:opacity-40"
                  >
                    رفض
                  </button>
                </div>
              )}

              {whatsappReady && (
                <div className="space-y-2 rounded-[10px] border border-[#D4AF37] bg-[#131A28] p-4">
                  <p className="font-ui text-[11px] text-[#D4AF37]">
                    رسالة واتساب جاهزة للإرسال من المالك:
                  </p>
                  <pre className="whitespace-pre-wrap text-[12px] text-[#F2EDE3] font-body">
                    {whatsappReady}
                  </pre>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(whatsappReady).catch(() => {});
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1800);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[#D4AF37] px-3 py-1.5 font-ui text-[11px] font-semibold text-[#070A12]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? "تم النسخ" : "نسخ الرسالة"}</span>
                  </button>
                </div>
              )}

              {/* Transition timeline */}
              <div className="border-t border-[rgba(255,255,255,0.06)] pt-4">
                <p className="mb-3 font-ui text-[11px] text-[#8A93A5]">سجل الحالات</p>
                <div className="space-y-2">
                  {(selected.timeline ?? []).map((t, i) => (
                    <div
                      key={i}
                      className="rounded-[8px] border border-[rgba(255,255,255,0.05)] bg-[#131A28] px-3 py-2 text-[12px]"
                    >
                      <span className="font-semibold text-[#D4AF37]">
                        {ORDER_STATUS_LABELS[t.status]?.ar || t.status}
                      </span>
                      <span className="mx-2 text-[#8A93A5]">·</span>
                      <span className="tabular-nums text-[#8A93A5]">
                        {new Date(t.at).toLocaleString("ar-EG")}
                      </span>
                      {t.note && <p className="mt-1 text-[#C9C3B6]">{t.note}</p>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
