/**
 * Pure helpers about the public Firebase config. Kept free of SDK imports on purpose: the
 * storefront only needs these, and pulling firebase/auth + firestore into the entry chunk costs
 * a shopper on 4G a second of download for a screen they may never open.
 */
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

export function isFirebaseClientConfigured(cfg: PublicFirebaseConfig | null): boolean {
  if (!cfg) return false;
  return Boolean(
    cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId && cfg.firestoreDatabaseId
  );
}

export { DB_ID_REQUIRED_MESSAGE };
