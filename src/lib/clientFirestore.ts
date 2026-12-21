import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import {
  isValidOrderCode,
  isValidSlug,
  type Edition,
  type Order,
  type PaymentMethod,
} from "../shared/types";
import { assertMoney } from "../shared/money";
import {
  initFirebaseClient,
  isFirebaseClientConfigured,
  type PublicFirebaseConfig,
} from "./firebase";

export const ORDER_MISMATCH_MESSAGE =
  "لم نتمكن من إتمام الطلب: بيانات الطلب غير متطابقة. أعد المحاولة أو راسلنا.";

export const SETTINGS_SAVE_ERROR =
  "تعذر حفظ الإعدادات: تأكد من تسجيل الدخول بحساب المالك (Google) ثم حاول مرة أخرى.";

/**
 * Writes settings/public from the owner's signed-in session (rules allow isOwner only).
 * Used by the studio settings screen so the owner never has to touch the console.
 */
export async function savePublicSettings(
  cfg: PublicFirebaseConfig | null,
  patch: Record<string, string>
): Promise<void> {
  if (!isFirebaseClientConfigured(cfg) || !cfg) {
    throw new Error(SETTINGS_SAVE_ERROR);
  }
  try {
    const { db } = initFirebaseClient(cfg);
    await setDoc(
      doc(db, "settings", "public"),
      { ...patch, updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch {
    throw new Error(SETTINGS_SAVE_ERROR);
  }
}

/**
 * Reads editions/{slug} directly from the named Firestore database (never "(default)").
 * Returns null for missing or draft slugs so the UI shows a real 404 state.
 */
export async function readPublicEditionFromFirestore(
  cfg: PublicFirebaseConfig | null,
  slug: string
): Promise<Edition | null> {
  if (!isValidSlug(slug) || !isFirebaseClientConfigured(cfg) || !cfg) {
    return null;
  }
  try {
    const { db } = initFirebaseClient(cfg);
    const snap = await getDoc(doc(db, "editions", slug));
    if (!snap.exists()) return null;
    const data = snap.data() as Edition;
    if (data.status !== "published") return null;
    return { ...data, slug };
  } catch {
    return null;
  }
}

export interface CreateOrderInput {
  code: string;
  edition: Edition;
  customerName: string;
  customerContact: string;
  customerEmail?: string;
  customerPhone?: string;
  paymentMethod: PaymentMethod;
  receiptUrl?: string | null;
  discountCode?: string;
  discountAmountEGPMinor?: number;
}

/**
 * Creates orders/{code} anonymously matching firestore.rules `validOrder` strictly.
 * Throws ORDER_MISMATCH_MESSAGE on permission-denied and logs payload shape only.
 */
export async function createAnonOrderInFirestore(
  cfg: PublicFirebaseConfig | null,
  input: CreateOrderInput
): Promise<void> {
  if (!isFirebaseClientConfigured(cfg) || !cfg) {
    throw new Error(ORDER_MISMATCH_MESSAGE);
  }
  const priceMinor = input.edition.priceEGPMinor;
  const disc = input.discountAmountEGPMinor ?? 0;
  assertMoney(priceMinor, "items[0].priceMinor");
  assertMoney(disc, "discountAmountEGPMinor");
  const totalEGPMinor = priceMinor - disc;
  assertMoney(totalEGPMinor, "totalEGPMinor");

  const payload: Record<string, unknown> = {
    code: input.code,
    editionSlug: input.edition.slug,
    items: [
      {
        productId: input.edition.slug,
        title: input.edition.title,
        priceMinor,
        qty: 1,
      },
    ],
    totalEGPMinor,
    currency: "EGP",
    paymentMethod: input.paymentMethod,
    customerName: input.customerName.trim().slice(0, 120),
    customerContact: input.customerContact.trim().slice(0, 160),
    status: "pending_review",
    createdAt: serverTimestamp(),
  };

  if (input.discountCode && input.discountCode.trim()) {
    payload.discountCode = input.discountCode.trim().toUpperCase();
    payload.discountAmountEGPMinor = disc;
  }
  if (input.customerEmail?.trim()) {
    payload.customerEmail = input.customerEmail.trim();
  }
  if (input.customerPhone?.trim()) {
    payload.customerPhone = input.customerPhone.trim();
  }
  if (input.receiptUrl) {
    payload.receiptUrl = input.receiptUrl;
  }

  try {
    const { db } = initFirebaseClient(cfg);
    await setDoc(doc(db, "orders", input.code), payload);
  } catch (err: unknown) {
    const errCode =
      typeof err === "object" && err && "code" in err
        ? String((err as { code?: unknown }).code)
        : "";
    console.error("[checkout] order create payload shape:", {
      keys: Object.keys(payload),
      code: payload.code,
      editionSlug: payload.editionSlug,
      itemPriceMinor: priceMinor,
      discountAmountEGPMinor: disc,
      totalEGPMinor,
      hasReceipt: Boolean(input.receiptUrl),
      receiptLen: input.receiptUrl ? input.receiptUrl.length : 0,
      status: payload.status,
      errCode,
    });
    if (errCode.includes("permission-denied") || errCode === "permission-denied") {
      throw new Error(ORDER_MISMATCH_MESSAGE);
    }
    throw new Error(ORDER_MISMATCH_MESSAGE);
  }
}

/**
 * Reads one order by exact MDD-XXXXXXXXXXXX code (allowed publicly by rules).
 */
export async function readOrderByCodeFromFirestore(
  cfg: PublicFirebaseConfig | null,
  code: string
): Promise<Order | null> {
  const normalized = code.trim().toUpperCase();
  if (!isValidOrderCode(normalized) || !isFirebaseClientConfigured(cfg) || !cfg) {
    return null;
  }
  try {
    const { db } = initFirebaseClient(cfg);
    const snap = await getDoc(doc(db, "orders", normalized));
    if (!snap.exists()) return null;
    const raw = snap.data() as Record<string, unknown>;
    const createdAtVal =
      raw.createdAt && typeof (raw.createdAt as { toDate?: () => Date }).toDate === "function"
        ? (raw.createdAt as { toDate: () => Date }).toDate().toISOString()
        : String(raw.createdAt || new Date().toISOString());
    return {
      ...(raw as unknown as Order),
      code: normalized,
      createdAt: createdAtVal,
    };
  } catch {
    return null;
  }
}
