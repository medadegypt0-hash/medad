import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, Link2, Trash2, X } from "lucide-react";
import { formatMinor } from "../../shared/money";
import {
  ORDER_STATUS_LABELS,
  isTestOrder,
  type Order,
  type OrderStatus,
} from "../../shared/types";
import { apiDeleteOrder, apiListOrders, apiOrderAction } from "../../lib/api";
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

function csvCell(v: unknown): string {
  const s = String(v ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

export function OrdersQueueView({
  lang,
  token,
  credentialsMissing,
}: OrdersQueueViewProps) {
  const ar = lang === "ar";
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "all">("all");
  const [hideTests, setHideTests] = useState(true);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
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

  const visibleOrders = useMemo(() => {
    return orders.filter((ord) => {
      if (hideTests && isTestOrder(ord)) return false;
      const day = String(ord.createdAt || "").slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      return true;
    });
  }, [orders, hideTests, dateFrom, dateTo]);

  const exportCsv = () => {
    const headers = [
      "Order Code",
      "Status",
      "Customer",
      "Phone",
      "Governorate",
      "Size",
      "Product",
      "Total (EGP)",
      "Shipping (EGP)",
      "Payment Method",
      "Created At",
    ];
    const rows = visibleOrders.map((o) => [
      o.code,
      ORDER_STATUS_LABELS[o.status]?.ar || o.status,
      o.customerName,
      o.customerPhone || o.customerContact,
      o.governorate || "",
      o.size || o.items?.[0]?.size || "",
      o.items?.[0]?.title || o.editionSlug,
      formatMinor(o.totalEGPMinor, "EGP"),
      formatMinor(o.shippingEGPMinor || 0, "EGP"),
      o.paymentMethod || "",
      o.createdAt,
    ]);
    const csv =
      "\uFEFF" +
      [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `midad-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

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

  const handleDeleteOrder = async (order: Order) => {
    setBusyCode(order.code);
    setError(null);
    try {
      await apiDeleteOrder(token, order.code);
      setOrders((prev) => prev.filter((o) => o.code !== order.code));
      if (selected?.code === order.code) setSelected(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر حذف الطلب");
    } finally {
      setBusyCode(null);
    }
  };

  if (loading) return <ColdStartLoader lang={lang} onRetry={() => void loadOrders(statusFilter)} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="midad-section-heading text-[22px]">
          {ar ? "إدارة الطلبات" : "Orders Queue"}
        </h1>
        <button
          type="button"
          onClick={exportCsv}
          disabled={visibleOrders.length === 0}
          className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#0F1420] px-4 font-ui text-[12px] text-[#D4AF37] disabled:opacity-40"
        >
          <Download className="h-4 w-4" />
          <span>{ar ? "تصدير CSV لشركة الشحن" : "Export Courier CSV"}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {error}
        </div>
      )}

      {/* Date range + Hide test orders */}
      <div className="flex flex-wrap items-center gap-3 text-[12px]">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#0F1420] px-3 py-2 text-[#C9C3B6]">
          <input
            type="checkbox"
            checked={hideTests}
            onChange={(e) => setHideTests(e.target.checked)}
            className="h-4 w-4 accent-[#D4AF37]"
          />
          <span>{ar ? "إخفاء الطلبات التجريبية" : "Hide test orders"}</span>
        </label>

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label={ar ? "من تاريخ" : "From date"}
          className="min-h-[38px] rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#0F1420] px-3 text-[#F2EDE3]"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label={ar ? "إلى تاريخ" : "To date"}
          className="min-h-[38px] rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#0F1420] px-3 text-[#F2EDE3]"
        />
      </div>

      {/* Status filter chips */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
        {FILTER_STATUSES.map((st) => {
          const active = statusFilter === st;
          const label =
            st === "all"
              ? ar
                ? "الكل"
                : "All"
              : ar
                ? ORDER_STATUS_LABELS[st].ar
                : ORDER_STATUS_LABELS[st].en;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-[999px] border px-4 font-ui text-[11px] whitespace-nowrap shrink-0 ${
                active
                  ? "border-[#D4AF37] bg-[#D4AF37] font-semibold text-[#070A12]"
                  : "border-[rgba(255,255,255,0.08)] bg-[#0F1420] text-[#C9C3B6]"
              }`}
            >
              <span>{label}</span>
              <span className="tabular-nums opacity-80">{counts[st] ?? 0}</span>
            </button>
          );
        })}
      </div>

      {visibleOrders.length === 0 ? (
        <div className="midad-card p-8 text-center text-[13px] text-[#C9C3B6]">
          {ar ? "لا توجد طلبات مطابقة للتصفية الحالية." : "No orders match this filter."}
        </div>
      ) : (
        <div className="midad-card divide-y divide-[rgba(255,255,255,0.06)] overflow-hidden">
          {visibleOrders.map((ord) => {
            const st = ORDER_STATUS_LABELS[ord.status]?.ar || ord.status;
            const testFlag = isTestOrder(ord);
            const size = ord.size || ord.items?.[0]?.size;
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
                    {testFlag && (
                      <span className="rounded-[6px] border border-[#E05C5C]/50 bg-[#3A161A] px-2 py-0.5 font-ui text-[10px] text-[#FFD9D9]">
                        {ar ? "تجريبي" : "TEST"}
                      </span>
                    )}
                    <span className="text-[#8A93A5]">·</span>
                    <span className="font-semibold text-[#F2EDE3]">{ord.customerName}</span>
                    <span className="text-[#8A93A5]">·</span>
                    <span className="tabular-nums text-[#8A93A5]">{ord.customerContact}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[12px] text-[#C9C3B6]">
                    <span>{ord.items?.[0]?.title || ord.editionSlug}</span>
                    {size && (
                      <span className="text-[#D4AF37] font-semibold">· مقاس {size}</span>
                    )}
                    {ord.governorate && <span>· {ord.governorate}</span>}
                    <span className="tabular-nums font-semibold text-[#D4AF37]">
                      · {formatMinor(ord.totalEGPMinor, "EGP")} ج.م
                    </span>
                    <span>· {st}</span>
                    <span className="tabular-nums text-[#8A93A5]">
                      · {formatAge(ord.createdAt)}
                    </span>
                  </div>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {(ord.status === "pending_review" || ord.status === "awaiting_transfer") && (
                    <button
                      type="button"
                      disabled={busyCode === ord.code}
                      onClick={() => void runAction(ord, "approve")}
                      className="midad-gold-btn min-h-[36px] cursor-pointer px-4 font-ui text-[11px] font-semibold"
                    >
                      تأكيد الدفع
                    </button>
                  )}
                  {ord.status === "paid" && (
                    <button
                      type="button"
                      disabled={busyCode === ord.code}
                      onClick={() => void runAction(ord, "deliver")}
                      className="midad-gold-btn min-h-[36px] cursor-pointer px-4 font-ui text-[11px] font-semibold"
                    >
                      تسليم
                    </button>
                  )}
                  {testFlag && (
                    <button
                      type="button"
                      disabled={busyCode === ord.code}
                      onClick={() => void handleDeleteOrder(ord)}
                      aria-label={ar ? "حذف الطلب التجريبي" : "Delete test order"}
                      className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-[10px] border border-[#E05C5C]/50 bg-[#3A161A] px-3 font-ui text-[11px] text-[#FFD9D9]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{ar ? "حذف" : "Delete"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelected(ord)}
                    className="min-h-[36px] cursor-pointer rounded-[10px] border border-[rgba(255,255,255,0.1)] bg-[#131A28] px-3 font-ui text-[11px] text-[#C9C3B6]"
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
            className="min-h-[42px] cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.3)] px-6 font-ui text-[12px] text-[#D4AF37]"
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
              <div className="space-y-1.5 rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#131A28] p-4">
                <p className="font-semibold text-[#F2EDE3]">{selected.customerName}</p>
                <p className="tabular-nums text-[#C9C3B6]">{selected.customerContact}</p>
                <p className="text-[#C9C3B6]">{selected.items?.[0]?.title}</p>
                {(selected.size || selected.items?.[0]?.size) && (
                  <p className="text-[#D4AF37]">
                    المقاس: {selected.size || selected.items?.[0]?.size}
                  </p>
                )}
                {selected.governorate && (
                  <p className="text-[#C9C3B6]">المحافظة: {selected.governorate}</p>
                )}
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
                    رسالة واتساب جاهزة للإرسال:
                  </p>
                  <pre className="whitespace-pre-wrap font-body text-[12px] text-[#F2EDE3]">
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
