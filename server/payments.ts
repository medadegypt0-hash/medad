export interface CardCheckoutInput {
  orderCode: string;
  editionSlug: string;
  title: string;
  amountMinor: number;
  currency: "EGP" | "USD";
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  returnUrl: string;
}

export interface CardCheckoutResult {
  provider: "paymob" | "stripe";
  redirectUrl: string;
  providerRef: string;
}

export interface CardWebhookVerification {
  ok: boolean;
  orderCode?: string;
  paid?: boolean;
  providerRef?: string;
  reason?: string;
}

export interface CardPaymentAdapter {
  providerName: "none" | "paymob" | "stripe";
  isConfigured(): boolean;
  createCheckout(input: CardCheckoutInput): Promise<CardCheckoutResult>;
  verifyWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): Promise<CardWebhookVerification>;
}

/**
 * Unconfigured card adapter — returns 501-ready error and NEVER simulates payment.
 */
class DisabledCardAdapter implements CardPaymentAdapter {
  readonly providerName = "none" as const;
  isConfigured(): boolean {
    return false;
  }
  async createCheckout(): Promise<CardCheckoutResult> {
    const err = new Error("Card payment provider is not configured on this server");
    (err as Error & { status?: number }).status = 501;
    throw err;
  }
  async verifyWebhook(): Promise<CardWebhookVerification> {
    return { ok: false, reason: "Card payment provider is not configured" };
  }
}

class PaymobCardAdapter implements CardPaymentAdapter {
  readonly providerName = "paymob" as const;
  isConfigured(): boolean {
    return Boolean(
      process.env.PAYMOB_API_KEY &&
        process.env.PAYMOB_INTEGRATION_ID &&
        process.env.PAYMOB_IFRAME_ID
    );
  }
  async createCheckout(_input: CardCheckoutInput): Promise<CardCheckoutResult> {
    if (!this.isConfigured()) {
      const err = new Error("Paymob credentials missing");
      (err as Error & { status?: number }).status = 501;
      throw err;
    }
    // Live Paymob integration requires configured API keys and a completed real charge + refund test.
    const err = new Error("Paymob live checkout test has not been verified yet");
    (err as Error & { status?: number }).status = 501;
    throw err;
  }
  async verifyWebhook(): Promise<CardWebhookVerification> {
    return { ok: false, reason: "Paymob HMAC secret not configured or live test pending" };
  }
}

class StripeCardAdapter implements CardPaymentAdapter {
  readonly providerName = "stripe" as const;
  isConfigured(): boolean {
    return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
  }
  async createCheckout(_input: CardCheckoutInput): Promise<CardCheckoutResult> {
    if (!this.isConfigured()) {
      const err = new Error("Stripe credentials missing");
      (err as Error & { status?: number }).status = 501;
      throw err;
    }
    const err = new Error("Stripe live checkout test has not been verified yet");
    (err as Error & { status?: number }).status = 501;
    throw err;
  }
  async verifyWebhook(): Promise<CardWebhookVerification> {
    return { ok: false, reason: "Stripe live test pending" };
  }
}

export function getCardPaymentAdapter(): CardPaymentAdapter {
  if (process.env.PAYMOB_API_KEY) {
    return new PaymobCardAdapter();
  }
  if (process.env.STRIPE_SECRET_KEY) {
    return new StripeCardAdapter();
  }
  return new DisabledCardAdapter();
}
