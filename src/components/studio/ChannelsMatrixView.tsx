import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { formatDisplayPrice } from "../../shared/money";

interface ChannelStatus {
  id: string;
  labelAr: string;
  labelEn: string;
  mode: "api" | "manual_export";
  configured: boolean;
  connectionState: "connected" | "disconnected" | "manual_export";
  statusLabelAr: string;
  requiredEnvVars: string[];
}

interface MatrixCell {
  channel: string;
  status: string;
  priceMinor: number;
  currency: string;
  salesCount: number;
  salesGrossMinor: number;
  lastError?: string;
  externalUrl?: string;
  externalListingId?: string;
}

interface MatrixRow {
  productId: string;
  title: string;
  type: string;
  priceEGPMinor: number;
  priceUSDMinor: number;
  channels: Record<string, MatrixCell>;
}

interface ChannelsMatrixViewProps {
  lang: "ar" | "en";
  token: string;
  credentialsMissing: boolean;
}

export function ChannelsMatrixView({ lang, token, credentialsMissing }: ChannelsMatrixViewProps) {
  const [statuses, setStatuses] = useState<ChannelStatus[]>([]);
  const [rows, setRows] = useState<MatrixRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string>("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token || credentialsMissing) return;
    setLoading(true);
    setError(null);
    try {
      const [sRes, mRes] = await Promise.all([
        fetch("/api/channels/status", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/channels/matrix", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (sRes.ok) {
        const sData = await sRes.json();
        setStatuses(sData.channels || []);
      }
      if (mRes.ok) {
        const mData = await mRes.json();
        setRows(mData.rows || []);
      } else {
        const errData = await mRes.json().catch(() => ({}));
        setError(errData.error || "تعذر تحميل مصفوفة القنوات.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطأ في الاتصال");
    } finally {
      setLoading(false);
    }
  }, [token, credentialsMissing]);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (
    channel: string,
    action: "validate" | "draft" | "publish" | "update" | "unpublish" | "sync-sales",
    productId?: string
  ) => {
    const key = `${channel}:${productId || "all"}:${action}`;
    setBusyKey(key);
    setMessage(null);
    setError(null);
    try {
      const resp = await fetch(`/api/channels/${encodeURIComponent(channel)}/${action}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(productId ? { productId } : {}),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setError(data.error || data.message || "تعذر تنفيذ العملية.");
      } else {
        setMessage(data.message || "تم تنفيذ العملية.");
        await load();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطأ غير متوقع");
    } finally {
      setBusyKey("");
    }
  };

  const downloadExport = async (channel: string, productId: string) => {
    setBusyKey(`${channel}:${productId}:export`);
    setError(null);
    try {
      const resp = await fetch(
        `/api/channels/${encodeURIComponent(channel)}/export/${encodeURIComponent(productId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        setError(data.error || "تعذر تنزيل حزمة التصدير.");
        return;
      }
      const blob = await resp.blob();
      const cd = resp.headers.get("content-disposition") || "";
      const match = cd.match(/filename="([^"]+)"/);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = match?.[1] || `${channel}-${productId}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMessage(lang === "ar" ? "تم تنزيل حزمة التصدير اليدوية." : "Manual export ZIP downloaded.");
    } finally {
      setBusyKey("");
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[rgba(212,175,55,0.18)] pb-5">
        <div>
          <p className="font-ui text-[11px] tracking-[0.12em] text-[#D4AF37]">
            {lang === "ar" ? "قنوات البيع" : "Sales Channels"}
          </p>
          <h1 className="mt-1 font-display text-[28px] font-bold text-[#F2EDE3]">
            {lang === "ar" ? "مصفوفة المنتجات والقنوات" : "Product × Channel Matrix"}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border border-[rgba(212,175,55,0.24)] bg-[#131A28] px-4 py-2 font-ui text-[12px] text-[#F2EDE3] hover:border-[#D4AF37]"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#D4AF37] ${loading ? "animate-spin" : ""}`} />
          <span>{lang === "ar" ? "تحديث" : "Refresh"}</span>
        </button>
      </div>

      {credentialsMissing && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {lang === "ar"
            ? "بيانات اعتماد Firestore غير مضبوطة على السيرفر — القنوات الخارجية ستظهر بحالة «غير متصل» حتى إضافة مفاتيحها."
            : "Firestore server credentials missing — external channels remain disconnected until env keys are set."}
        </div>
      )}

      {message && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-4 py-3 text-[13px] text-[#F2EDE3]">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-[10px] border border-[#E8C766]/50 bg-[#1B1418] px-4 py-3 text-[13px] text-[#F2EDE3]">
          {error}
        </div>
      )}

      {/* Channel Connection Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statuses.map((ch) => (
          <div key={ch.id} className="midad-card p-5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[17px] font-bold text-[#F2EDE3]">
                {lang === "ar" ? ch.labelAr : ch.labelEn}
              </h2>
              <span
                className={`font-ui text-[11px] font-semibold ${
                  ch.connectionState === "connected"
                    ? "text-[#D4AF37]"
                    : ch.connectionState === "manual_export"
                      ? "text-[#C9C3B6]"
                      : "text-[#8A93A5]"
                }`}
              >
                {ch.statusLabelAr}
              </span>
            </div>
            {ch.requiredEnvVars.length > 0 && !ch.configured && (
              <p className="text-[11px] leading-[1.6] text-[#8A93A5]" dir="ltr">
                {ch.requiredEnvVars.join(" · ")}
              </p>
            )}
            {ch.mode === "api" && (
              <button
                type="button"
                disabled={busyKey === `${ch.id}:all:sync-sales`}
                onClick={() => void runAction(ch.id, "sync-sales")}
                className="mt-2 cursor-pointer rounded-[8px] border border-[rgba(255,255,255,0.08)] bg-[#0F1420] px-3 py-1.5 font-ui text-[11px] text-[#C9C3B6] hover:border-[#D4AF37] hover:text-[#F2EDE3]"
              >
                {lang === "ar" ? "مزامنة المبيعات" : "Sync Sales"}
              </button>
            )}
          </div>
        ))}
      </section>

      {/* Matrix Table */}
      <section className="midad-card overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse text-start text-[12px]">
          <thead>
            <tr className="border-b border-[rgba(212,175,55,0.2)] bg-[#0F1420] text-[#8A93A5]">
              <th className="px-4 py-3 text-start font-ui font-semibold">
                {lang === "ar" ? "المنتج" : "Product"}
              </th>
              <th className="px-4 py-3 text-start font-ui font-semibold">Etsy</th>
              <th className="px-4 py-3 text-start font-ui font-semibold">Salla</th>
              <th className="px-4 py-3 text-start font-ui font-semibold">Gumroad</th>
              <th className="px-4 py-3 text-start font-ui font-semibold">Amazon KDP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(255,255,255,0.06)]">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#8A93A5]">
                  {lang === "ar"
                    ? "لا توجد منتجات لعرضها في مصفوفة القنوات بعد."
                    : "No products in the channel matrix yet."}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.productId} className="align-top">
                  <td className="px-4 py-4">
                    <p className="font-display text-[15px] font-bold text-[#F2EDE3]">{row.title}</p>
                    <p className="mt-1 tabular-nums text-[11px] text-[#D4AF37]">
                      {formatDisplayPrice(row.priceEGPMinor, "EGP", lang)}
                      {row.priceUSDMinor > 0 && (
                        <span className="text-[#8A93A5]">
                          {" · "}
                          {formatDisplayPrice(row.priceUSDMinor, "USD", lang)}
                        </span>
                      )}
                    </p>
                  </td>
                  {(["etsy", "salla", "gumroad", "kdp"] as const).map((cid) => {
                    const cell = row.channels[cid];
                    const isExportable = cid === "kdp" || cid === "gumroad";
                    return (
                      <td key={cid} className="px-4 py-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-ui text-[11px] font-semibold text-[#F2EDE3]">
                            {cell?.status || "غير متصل"}
                          </span>
                          <span className="tabular-nums text-[11px] text-[#8A93A5]">
                            {cell?.salesCount ?? 0} {lang === "ar" ? "مبيعة" : "sales"}
                          </span>
                        </div>
                        {cell?.lastError && (
                          <p className="text-[11px] leading-[1.5] text-[#E8C766]">{cell.lastError}</p>
                        )}
                        <div className="flex flex-wrap gap-1.5">
                          {cid !== "kdp" && (
                            <>
                              <button
                                type="button"
                                disabled={busyKey === `${cid}:${row.productId}:draft`}
                                onClick={() => void runAction(cid, "draft", row.productId)}
                                className="cursor-pointer rounded-[6px] border border-[rgba(255,255,255,0.1)] bg-[#131A28] px-2.5 py-1 text-[10px] text-[#C9C3B6] hover:border-[#D4AF37]"
                              >
                                {lang === "ar" ? "مسودة" : "Draft"}
                              </button>
                              <button
                                type="button"
                                disabled={busyKey === `${cid}:${row.productId}:publish`}
                                onClick={() => void runAction(cid, "publish", row.productId)}
                                className="cursor-pointer rounded-[6px] border border-[rgba(212,175,55,0.3)] bg-[#0F1420] px-2.5 py-1 text-[10px] text-[#D4AF37] hover:bg-[#D4AF37]/10"
                              >
                                {lang === "ar" ? "نشر" : "Publish"}
                              </button>
                            </>
                          )}
                          {isExportable && (
                            <button
                              type="button"
                              disabled={busyKey === `${cid}:${row.productId}:export`}
                              onClick={() => void downloadExport(cid, row.productId)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] border border-[rgba(212,175,55,0.28)] bg-[#131A28] px-2.5 py-1 text-[10px] text-[#F2EDE3] hover:border-[#D4AF37]"
                            >
                              <Download className="h-3 w-3 text-[#D4AF37]" />
                              <span>{lang === "ar" ? "تصدير ZIP" : "Export ZIP"}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
