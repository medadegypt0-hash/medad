import type { NextFunction, Request, Response } from "express";

export interface AuthenticatedOwner {
  email: string;
  uid: string;
}

export function getOwnerEmails(): string[] {
  return (process.env.OWNER_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Verifies a Firebase ID token using Google's Identity Toolkit accounts:lookup
 * (uses public FIREBASE_API_KEY only — no Admin SDK IAM needed) or tokeninfo fallback.
 */
async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ email: string; emailVerified: boolean; uid: string } | null> {
  const apiKey = (process.env.FIREBASE_API_KEY ?? "").trim();
  if (apiKey) {
    try {
      const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          users?: Array<{
            localId?: string;
            email?: string;
            emailVerified?: boolean;
          }>;
        };
        const user = data.users?.[0];
        if (user?.email && user.localId) {
          return {
            email: user.email.toLowerCase(),
            emailVerified: Boolean(user.emailVerified),
            uid: user.localId,
          };
        }
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function attachOwnerIfPresent(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  next();
}

export async function requireOwner(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: "Sign-in required" });
    return;
  }

  const verified = await verifyFirebaseIdToken(match[1].trim());
  if (!verified || !verified.emailVerified) {
    res.status(403).json({ error: "Verified Google account required" });
    return;
  }

  const owners = getOwnerEmails();
  if (owners.length === 0 || !owners.includes(verified.email)) {
    res.status(403).json({ error: "Owner access denied" });
    return;
  }

  (req as Request & { owner?: AuthenticatedOwner }).owner = {
    email: verified.email,
    uid: verified.uid,
  };
  next();
}
