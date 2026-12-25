import { useEffect, useRef, useState } from "react";
import { MessageCircle, MessageSquareText, Send, X } from "lucide-react";
import { formatMinor } from "../shared/money";
import { apiSendAssistantMessage, type AssistantReplyPayload } from "../lib/api";

interface AssistantSheetProps {
  lang: "ar" | "en";
  open: boolean;
  onClose: () => void;
  initialPrompt?: string;
  currentPage: string;
  whatsappNumber: string;
  onNavigate: (path: string) => void;
}

interface ChatEntry {
  role: "user" | "assistant";
  text: string;
  recommended?: AssistantReplyPayload["recommended"];
  fallback?: boolean;
  whatsappNumber?: string;
}

const QUICK_CHIPS = [
  { ar: "احصل على توصية ذكية", en: "Get a smart recommendation" },
  { ar: "اكتشف الأنسب لاحتياجك", en: "Find the best fit for your goal" },
  { ar: "قارن بين المنتجات", en: "Compare products" },
];

export function AssistantSheet({
  lang,
  open,
  onClose,
  initialPrompt,
  currentPage,
  whatsappNumber,
  onNavigate,
}: AssistantSheetProps) {
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const sentInitialRef = useRef<string>("");

  const sendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || loading) return;

    const nextHistory: ChatEntry[] = [...messages, { role: "user", text: clean }];
    setMessages(nextHistory);
    setInput("");
    setLoading(true);
    setLastFailedPrompt(null);

    try {
      const res = await apiSendAssistantMessage(
        nextHistory.map((m) => ({ role: m.role, text: m.text })),
        currentPage
      );
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: res.reply,
          recommended: res.recommended,
          fallback: res.fallback,
          whatsappNumber: res.whatsappNumber || whatsappNumber,
        },
      ]);
    } catch (err) {
      setLastFailedPrompt(clean);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text:
            err instanceof Error
              ? err.message
              : "تعذر الرد حالياً، يمكنك إعادة المحاولة أو مراسلتنا عبر واتساب.",
          fallback: true,
          whatsappNumber,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && initialPrompt && sentInitialRef.current !== initialPrompt) {
      sentInitialRef.current = initialPrompt;
      void sendMessage(initialPrompt);
    }
  }, [open, initialPrompt]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  if (!open) return null;

  const waClean = (whatsappNumber || "").replace(/[^\d]/g, "");

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: "rgba(7, 10, 18, 0.72)" }}
      data-testid="assistant-sheet"
    >
      <div className="flex h-full w-full flex-col border-s border-[rgba(212,175,55,0.3)] bg-[#0F1420] sm:w-[420px]">
        {/* Header */}
        <div className="border-b border-[rgba(212,175,55,0.18)] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#D4AF37] bg-[#131A28] text-[#D4AF37]">
                <MessageSquareText className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-[19px] font-bold text-[#F2EDE3]">
                  مساعد مداد الذكي
                </h2>
                <p className="mt-0.5 text-[12px] text-[#C9C3B6]">
                  يساعدك تختار الأنسب، ويجاوب على أسئلتك عن المنتجات والتسليم والدفع.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={lang === "ar" ? "إغلاق" : "Close"}
              className="cursor-pointer rounded-[8px] p-1.5 text-[#8A93A5] hover:text-[#F2EDE3]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Exactly 3 quick chips */}
          <div className="mt-4 flex flex-wrap gap-2">
            {QUICK_CHIPS.map((c) => (
              <button
                key={c.ar}
                type="button"
                onClick={() => void sendMessage(lang === "ar" ? c.ar : c.en)}
                className="cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.24)] bg-[#131A28] px-3 py-1.5 font-ui text-[11px] text-[#C9C3B6] transition-colors hover:border-[#D4AF37] hover:text-[#F2EDE3]"
              >
                {lang === "ar" ? c.ar : c.en}
              </button>
            ))}
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {messages.length === 0 && (
            <p className="text-[13px] text-[#8A93A5]">
              {lang === "ar"
                ? "اختر أحد الاقتراحات أعلاه أو اكتب سؤالك عن المنتجات أو الدفع أو التسليم."
                : "Choose a quick prompt above or ask about products, payment, or delivery."}
            </p>
          )}

          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`flex flex-col gap-2 ${
                m.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[90%] rounded-[12px] px-4 py-3 text-[13px] leading-[1.75] ${
                  m.role === "user"
                    ? "bg-[#D4AF37] text-[#070A12]"
                    : "border border-[rgba(255,255,255,0.08)] bg-[#131A28] text-[#F2EDE3]"
                }`}
              >
                {m.text}
              </div>

              {/* Up to 2 recommended edition mini-cards (3 on fallback) */}
              {m.recommended && m.recommended.length > 0 && (
                <div className="w-full space-y-2 pt-1">
                  {m.recommended.map((ed) => (
                    <button
                      key={ed.slug}
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigate(`/p/${ed.slug}`);
                      }}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#070A12] p-2.5 text-start transition-colors hover:border-[#D4AF37]"
                    >
                      {ed.coverImageUrl && (
                        <img
                          src={ed.coverImageUrl}
                          alt={ed.title}
                          className="h-14 w-11 shrink-0 rounded-[6px] object-cover"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-display text-[15px] font-bold text-[#F2EDE3]">
                          {ed.title}
                        </p>
                        <p className="tabular-nums text-[12px] text-[#D4AF37]">
                          {formatMinor(ed.priceEGPMinor, "EGP")} ج.م
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {m.fallback && waClean && (
                <a
                  href={`https://wa.me/${waClean}`}
                  target="_blank"
                  rel="noreferrer"
                  className="midad-gold-btn mt-1 inline-flex items-center gap-2 px-4 py-2 font-ui text-[11px] font-semibold"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>راسلنا على واتساب</span>
                </a>
              )}
            </div>
          ))}

          {lastFailedPrompt && !loading && (
            <button
              type="button"
              onClick={() => void sendMessage(lastFailedPrompt)}
              className="min-h-[40px] cursor-pointer self-start rounded-[999px] border border-[rgba(212,175,55,0.4)] bg-[#131A28] px-4 font-ui text-[12px] text-[#D4AF37] hover:border-[#D4AF37]"
            >
              {lang === "ar" ? "إعادة المحاولة" : "Retry"}
            </button>
          )}

          {loading && (
            <div className="space-y-2 rounded-[12px] border border-[rgba(255,255,255,0.06)] bg-[#131A28] p-4">
              <div className="midad-skeleton h-3 w-3/4 rounded" />
              <div className="midad-skeleton h-3 w-1/2 rounded" />
              <p className="pt-1 text-[11px] text-[#8A93A5]">
                {lang === "ar" ? "جارٍ تجهيز الرد…" : "Preparing reply…"}
              </p>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="flex items-center gap-2 border-t border-[rgba(212,175,55,0.18)] p-4"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={lang === "ar" ? "اكتب سؤالك هنا…" : "Ask your question…"}
            className="flex-1 rounded-[999px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 py-2.5 text-[13px] text-[#F2EDE3] placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label={lang === "ar" ? "إرسال" : "Send"}
            className="midad-gold-btn flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
