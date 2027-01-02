import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  GoogleAuthProvider,
  getAuth,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { initializeFirestore, type Firestore } from "firebase/firestore";
import {
  DB_ID_REQUIRED_MESSAGE,
  PREVIEW_ORIGIN_AUTH_ERROR,
  isFirebaseClientConfigured,
  type PublicFirebaseConfig,
} from "./firebaseConfig";

export * from "./firebaseConfig";

let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;
let cachedAuth: Auth | null = null;

/**
 * Initializes Firebase client SDK strictly using the named FIRESTORE_DATABASE_ID.
 * Refuses to fall back to "(default)" per R1.
 */
export function initFirebaseClient(cfg: PublicFirebaseConfig): {
  app: FirebaseApp;
  db: Firestore;
  auth: Auth;
} {
  const dbId = (cfg.firestoreDatabaseId || "").trim();
  if (!dbId) {
    throw new Error(DB_ID_REQUIRED_MESSAGE);
  }

  if (!cachedApp) {
    cachedApp =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            apiKey: cfg.apiKey,
            authDomain: cfg.authDomain,
            projectId: cfg.projectId,
            appId: cfg.appId,
          });
  }

  if (!cachedDb) {
    // Explicit named Firestore database id — never falls back to (default).
    cachedDb = initializeFirestore(cachedApp, {}, dbId);
  }

  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }

  return { app: cachedApp, db: cachedDb, auth: cachedAuth };
}

export function getFirebaseAuthInstance(): Auth | null {
  return cachedAuth;
}

/**
 * Google sign-in for the owner.
 *
 * The popup flow only works while the page and the Firebase auth handler share a storage
 * partition. Once the shop is served from its own domain (the Cloudflare proxy), the handler
 * is cross-origin, Chrome and Safari partition its storage, and the popup never hands the
 * credential back: the button spins for ever and the owner is locked out of the studio.
 * So the default is the full-page redirect; the popup stays as the fallback for browsers
 * where the redirect is refused outright.
 */
export async function signInWithGoogleOwner(cfg: PublicFirebaseConfig): Promise<User> {
  if (!isFirebaseClientConfigured(cfg)) {
    throw new Error(PREVIEW_ORIGIN_AUTH_ERROR);
  }
  const { auth } = initFirebaseClient(cfg);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    await signInWithRedirect(auth, provider);
    // The browser is leaving for Google; onAuthStateChanged picks the user up on the way back.
    return await new Promise<User>(() => {});
  } catch {
    // Redirect refused here (some embedded browsers): fall through to the popup.
  }

  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err && "code" in err
        ? String((err as { code?: unknown }).code)
        : "";
    if (
      code === "auth/unauthorized-domain" ||
      code === "auth/operation-not-supported-in-this-environment" ||
      code === "auth/popup-blocked" ||
      code === "auth/web-storage-unsupported" ||
      code === "auth/network-request-failed"
    ) {
      throw new Error(PREVIEW_ORIGIN_AUTH_ERROR);
    }
    if (code === "auth/popup-closed-by-user") {
      throw new Error("تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.");
    }
    throw new Error(PREVIEW_ORIGIN_AUTH_ERROR);
  }
}

/**
 * Reads the result of a redirect sign-in. Call it once on boot: it resolves with the owner on
 * a successful return from Google and swallows the "no redirect in progress" case.
 */
export async function completeRedirectSignIn(
  cfg: PublicFirebaseConfig
): Promise<{ user: User | null; errorCode: string }> {
  if (!isFirebaseClientConfigured(cfg)) return { user: null, errorCode: "" };
  const { auth } = initFirebaseClient(cfg);
  try {
    const result = await getRedirectResult(auth);
    return { user: result?.user ?? null, errorCode: "" };
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err && "code" in err
        ? String((err as { code?: unknown }).code)
        : err instanceof Error
          ? err.message
          : "unknown";
    return { user: null, errorCode: code };
  }
}

export async function signOutOwner(): Promise<void> {
  if (cachedAuth) {
    await signOut(cachedAuth);
  }
}
