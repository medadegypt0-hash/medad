import { useEffect, useState } from "react";
import { Check, Copy, Sparkles } from "lucide-react";
import type { ReplyThread } from "../../shared/types";
import { apiGenerateCopilotReplies, apiGetCopilotThreads } from "../../lib/api";

interface CopilotViewProps {
  lang: "ar" | "en";
  token: string;
  credentialsMissing: boolean;
}

export function CopilotView({ lang, token, credentialsMissing }: CopilotViewProps) {
  const [customerMessage, setCustomerMessage] = useState("");
  const [orderCode, setOrderCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [slowWake, setSlowWake] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    short: string;
    warm: string;
    firm: string;
    factsUsed: string[];
  } | null>(null);
  const [threads, setThreads] = useState<ReplyThread[]>([]);
  const [usedToday, setUsedToday] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!token || credentialsMissing) return;
    apiGetCopilotThreads(token)
      .then((res) => {
        setThreads(res.threads);
        setUsedToday(res.usedToday);
      })
      .catch(() => {});
  }, [token, credentialsMissing]);

  const handleGenerate = async () => {
    if (!customerMessage.trim()) return;
    setLoading(true);
    setSlowWake(false);
    setError(null);
    const t = window.setTimeout(() => setSlowWake(true), 8000);
    try {
      const res = await apiGenerateCopilotReplies(
        token,
        customerMessage.trim(),
        orderCode.trim() || undefined
      );
      setResult({
        short: res.short,
        warm: res.warm,
        firm: res.firm,
        factsUsed: res.factsUsed,
      });
      setThreads((prev) => [res.thread, ...prev.slice(0, 19)]);
      setUsedToday((u) => u + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر توليد الردود");
    } finally {
      window.clearTimeout(t);
      setSlowWake(false);
      setLoading(false);
    }
  };

  const copyReply = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const registers = result
    ? [
        { key: "short", label: "مختصر", text: result.short },
        { key: "warm", label: "دافئ", text: result.warm },
        { key: "firm", label: "حاسم", text: result.firm },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="midad-section-heading text-[22px]">
          {lang === "ar" ? "مساعد الردود للمالك" : "Owner Reply Copilot"}
        </h1>
        <span className="tabular-nums text-[12px] text-[#8A93A5]">
          {usedToday} / 100
        </span>
      </div>

      {error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Input */}
        <section className="midad-card space-y-4 p-6 lg:col-span-5">
          <label className="block">
            <span className="mb-2 block font-ui text-[12px] text-[#F2EDE3]">
              الصق رسالة العميل
            </span>
            <textarea
              rows={7}
              value={customerMessage}
              onChange={(e) => setCustomerMessage(e.target.value)}
              placeholder="مثال: لو سمحت عايز أعرف حالة طلبي MDD-..."
              className="w-full rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] p-4 text-[13px] leading-[1.8] text-[#F2EDE3] placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
              كود الطلب (اختياري)
            </span>
            <input
              type="text"
              value={orderCode}
              onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
              placeholder="MDD-XXXXXXXXXXXX"
              className="tabular-nums w-full rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#131A28] px-3.5 py-2.5 text-[13px] text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
            />
          </label>

          <button
            type="button"
            disabled={loading || !customerMessage.trim()}
            onClick={() => void handleGenerate()}
            className="midad-gold-btn inline-flex w-full cursor-pointer items-center justify-center gap-2 py-3 font-ui text-[12px] font-semibold"
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {loading
                ? slowWake
                  ? "الخادم يستيقظ، قد يستغرق دقيقة"
                  : "جارٍ التحميل…"
                : "اقتراح ثلاثة ردود"}
            </span>
          </button>
        </section>

        {/* Right: Three registers */}
        <section className="space-y-4 lg:col-span-7">
          {!result && !loading && (
            <div className="midad-card p-8 text-center text-[13px] text-[#8A93A5]">
              الصق رسالة العميل في اليمين لتوليد ثلاثة ردود (مختصر · دافئ · حاسم) مبنية على الحقائق فقط.
            </div>
          )}

          {loading && (
            <div className="midad-card space-y-3 p-6">
              <div className="midad-skeleton h-4 w-1/3 rounded" />
              <div className="midad-skeleton h-16 w-full rounded" />
              <div className="midad-skeleton h-16 w-full rounded" />
            </div>
          )}

          {registers.map((r) => (
            <div key={r.key} className="midad-card p-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-display text-[18px] font-bold text-[#D4AF37]">
                  {r.label}
                </span>
                <div className="flex items-center gap-3">
                  <span className="tabular-nums text-[11px] text-[#8A93A5]">
                    {r.text.length} حرف
                  </span>
                  <button
                    type="button"
                    onClick={() => copyReply(r.key, r.text)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-[rgba(212,175,55,0.28)] bg-[#131A28] px-3 py-1 font-ui text-[11px] text-[#F2EDE3] hover:border-[#D4AF37]"
                  >
                    {copiedKey === r.key ? (
                      <Check className="h-3.5 w-3.5 text-[#D4AF37]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedKey === r.key ? "تم النسخ" : "نسخ"}</span>
                  </button>
                </div>
              </div>
              <p className="text-[14px] leading-[1.8] text-[#F2EDE3]">{r.text}</p>
            </div>
          ))}

          {result && result.factsUsed.length > 0 && (
            <div className="rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#131A28] p-4 text-[12px] text-[#8A93A5]">
              <p className="mb-1.5 font-ui text-[11px] text-[#C9C3B6]">الحقائق المستخدمة:</p>
              <ul className="space-y-1">
                {result.factsUsed.map((f, i) => (
                  <li key={i}>• {f}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {threads.length > 0 && (
        <section className="pt-4">
          <h2 className="midad-section-heading mb-4 text-[18px]">سجل الردود السابقة</h2>
          <div className="midad-card divide-y divide-[rgba(255,255,255,0.06)] overflow-hidden">
            {threads.slice(0, 8).map((th) => (
              <div key={th.id} className="p-4 text-[13px]">
                <p className="text-[#F2EDE3] font-semibold line-clamp-1">{th.customerMessage}</p>
                <p className="mt-1 text-[12px] text-[#8A93A5] line-clamp-2">
                  {th.replies?.[0]}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
