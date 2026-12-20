import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { initializeFirestore, type Firestore } from "firebase/firestore";
import { DB_ID_REQUIRED_MESSAGE } from "../shared/types";

export interface PublicFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  firestoreDatabaseId: string;
}

export const PREVIEW_ORIGIN_AUTH_ERROR =
  "Sign-in is unavailable on this preview origin. Open the deployed site.";

let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;
let cachedAuth: Auth | null = null;

export function isFirebaseClientConfigured(cfg: PublicFirebaseConfig | null): boolean {
  if (!cfg) return false;
  return Boolean(
    cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId && cfg.firestoreDatabaseId
  );
}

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
  if (!dbId || dbId === "(default)") {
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

export async function signInWithGoogleOwner(cfg: PublicFirebaseConfig): Promise<User> {
  if (!isFirebaseClientConfigured(cfg)) {
    throw new Error(PREVIEW_ORIGIN_AUTH_ERROR);
  }
  const { auth } = initFirebaseClient(cfg);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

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

export async function signOutOwner(): Promise<void> {
  if (cachedAuth) {
    await signOut(cachedAuth);
  }
}
