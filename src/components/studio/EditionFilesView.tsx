import { useEffect, useState } from "react";
import { FileUp, CheckCircle2, AlertTriangle } from "lucide-react";
import type { Edition } from "../../shared/types";

interface EditionFilesViewProps {
  lang: "ar" | "en";
  token: string | null;
  credentialsMissing: boolean;
}

const CHUNK_BYTES = 480_000; // ~640 KB of base64, inside both the 4 MB body and Firestore's 1 MiB doc

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Attaches the finished file (the designed PDF) to an edition, straight from the owner's browser.
 * Chunks go up one call at a time; the last one writes the meta document with the sha256, and the
 * download route refuses to serve anything whose checksum does not match.
 */
export function EditionFilesView({ lang, token, credentialsMissing }: EditionFilesViewProps) {
  const ar = lang === "ar";
  const [editions, setEditions] = useState<Edition[]>([]);
  const [slug, setSlug] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [done, setDone] = useState<{ slug: string; checksum: string; bytes: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list: Array<{ slug: string; title: string; status?: string }> = [];
        const seen = new Set<string>();
        const res = await fetch(`/api/editions?cb=${Date.now()}`, { cache: "no-store" });
        const data = (await res.json()) as { editions?: Edition[] };
        for (const ed of data.editions ?? []) {
          if (ed.slug && !seen.has(ed.slug)) {
            seen.add(ed.slug);
            list.push({ slug: ed.slug, title: ed.title, status: ed.status });
          }
        }
        if (token) {
          const pRes = await fetch("/api/studio/products", {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (pRes.ok) {
            const pData = (await pRes.json()) as { products?: Array<{ slug?: string; id: string; title: string; status?: string; physical?: boolean; type?: string }> };
            for (const p of pData.products ?? []) {
              const s = p.slug || p.id;
              if (p.physical === true || p.type === "physical") continue;
              if (s && !seen.has(s)) {
                seen.add(s);
                list.push({ slug: s, title: `${p.title} (${p.status === "draft" ? "مسودة" : p.status || ""})`, status: p.status });
              }
            }
          }
        }
        if (!active) return;
        setEditions(list as Edition[]);
      } catch {
        if (active) setEditions([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const upload = async () => {
    if (!token || !slug || !file) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const checksum = await sha256Hex(bytes);
      const totalChunks = Math.max(1, Math.ceil(bytes.length / CHUNK_BYTES));
      for (let index = 0; index < totalChunks; index += 1) {
        const slice = bytes.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES);
        setProgress(`${index + 1} / ${totalChunks}`);
        const res = await fetch(`/api/company/edition/${encodeURIComponent(slug)}/file/chunk`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            index,
            totalChunks,
            data: toBase64(slice),
            checksum,
            bytes: bytes.length,
            contentType: file.type || "application/pdf",
            filename: file.name,
          }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || `HTTP ${res.status}`);
        }
      }
      setDone({ slug, checksum, bytes: bytes.length });
      setProgress("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل الرفع");
    } finally {
      setBusy(false);
    }
  };

  if (credentialsMissing) {
    return (
      <div className="midad-card p-6 text-[13px] text-[#E8C766]">
        {ar ? "السيرفر مش متظبط على قاعدة البيانات، الرفع مش هينفع." : "Server credentials are missing."}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="midad-card p-6">
        <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">
          {ar ? "ملفات الإصدارات" : "Edition files"}
        </h2>
        <p className="mt-2 text-[13px] leading-[1.8] text-[#C9C3B6]">
          {ar
            ? "ارفع ملف الإصدار النهائي (PDF). الملف بيتقسم لأجزاء وبيتخزن في قاعدة البيانات، والتحميل بيتأكد من البصمة قبل ما يتبعت."
            : "Upload the edition's finished file. It is stored in chunks and served only when its checksum matches."}
        </p>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
              {ar ? "الإصدار" : "Edition"}
            </span>
            <select
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              className="w-full rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 py-2.5 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
            >
              <option value="">{ar ? "اختر الإصدار" : "Choose an edition"}</option>
              {editions.map((edition) => (
                <option key={edition.slug} value={edition.slug}>
                  {edition.title} — {edition.slug}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
              {ar ? "الملف (PDF أو ZIP)" : "File (PDF or ZIP)"}
            </span>
            <input
              type="file"
              accept="application/pdf,application/zip"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="w-full cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 py-2.5 text-[12px] text-[#C9C3B6] file:me-3 file:cursor-pointer file:rounded-[8px] file:border-0 file:bg-[#D4AF37] file:px-3 file:py-1.5 file:font-ui file:text-[11px] file:text-[#070A12]"
            />
          </label>
        </div>

        <button
          type="button"
          disabled={busy || !slug || !file || !token}
          onClick={upload}
          className="midad-gold-btn mt-5 inline-flex cursor-pointer items-center gap-2 px-6 py-2.5 font-ui text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
        >
          <FileUp className="h-4 w-4" />
          {busy ? `${ar ? "جارٍ الرفع" : "Uploading"} ${progress}` : ar ? "ارفع الملف" : "Upload file"}
        </button>

        {error && (
          <p className="mt-4 flex items-center gap-2 text-[12px] text-[#E8C766]">
            <AlertTriangle className="h-4 w-4" /> {error}
          </p>
        )}
        {done && (
          <div className="mt-4 rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-4 py-3 text-[12px] leading-[1.8] text-[#E8C766]">
            <p className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 text-[#D4AF37]" />
              {ar ? "الملف اترفع" : "File stored"} — {done.slug}
            </p>
            <p className="mt-1 tabular-nums text-[#C9C3B6]">sha256: {done.checksum}</p>
            <p className="tabular-nums text-[#C9C3B6]">
              {Math.round(done.bytes / 1024)} KB · {Math.ceil(done.bytes / CHUNK_BYTES)}{" "}
              {ar ? "جزء" : "chunks"}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
