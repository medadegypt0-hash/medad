const MAX_RECEIPT_BYTES = 350 * 1024;

function dataUrlByteSize(url: string): number {
  const comma = url.indexOf(",");
  if (comma === -1) return 0;
  return Math.floor(((url.length - comma - 1) * 3) / 4);
}

/**
 * Compresses a JPEG or PNG receipt file on canvas to fit <= 350 KB base64.
 * Explicitly rejects SVG files with exact Arabic message "صيغة غير مدعومة".
 */
export function compressReceiptImage(file: File): Promise<{ dataUrl: string; bytes: number }> {
  return new Promise((resolve, reject) => {
    const isSvg =
      file.type.toLowerCase().includes("svg") ||
      file.name.toLowerCase().endsWith(".svg");
    if (isSvg || !/^image\/(jpeg|jpg|png)$/i.test(file.type)) {
      reject(new Error("صيغة غير مدعومة"));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذر قراءة الملف"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("صيغة غير مدعومة"));
      img.onload = () => {
        const maxDim = 1400;
        let w = img.naturalWidth;
        let h = img.naturalHeight;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("تعذر ضغط الصورة"));
          return;
        }
        ctx.fillStyle = "#F2EDE3";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        let quality = 0.84;
        let dataUrl = canvas.toDataURL("image/jpeg", quality);
        while (dataUrlByteSize(dataUrl) > MAX_RECEIPT_BYTES && quality > 0.36) {
          quality -= 0.08;
          dataUrl = canvas.toDataURL("image/jpeg", Math.max(quality, 0.35));
        }
        const bytes = dataUrlByteSize(dataUrl);
        if (bytes > MAX_RECEIPT_BYTES) {
          // One more downscale pass
          const small = document.createElement("canvas");
          small.width = Math.max(1, Math.round(w * 0.65));
          small.height = Math.max(1, Math.round(h * 0.65));
          const sctx = small.getContext("2d");
          if (sctx) {
            sctx.fillStyle = "#F2EDE3";
            sctx.fillRect(0, 0, small.width, small.height);
            sctx.drawImage(canvas, 0, 0, small.width, small.height);
            dataUrl = small.toDataURL("image/jpeg", 0.62);
          }
        }
        const finalBytes = dataUrlByteSize(dataUrl);
        if (finalBytes > MAX_RECEIPT_BYTES) {
          reject(new Error("حجم الإيصال أكبر من الحد المسموح (350 KB)."));
          return;
        }
        resolve({ dataUrl, bytes: finalBytes });
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}
