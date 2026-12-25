import type { Product } from "../../src/shared/types.ts";

export type ChannelId = "midad" | "etsy" | "salla" | "gumroad" | "kdp";

export type ChannelConnectionState = "connected" | "disconnected" | "manual_export";

export type ChannelListingStatus =
  | "غير متصل"
  | "draft"
  | "published"
  | "unpublished"
  | "manual_export"
  | "error";

export interface ChannelListingRecord {
  id: string; // `${productId}__${channel}`
  productId: string;
  channel: ChannelId;
  status: ChannelListingStatus;
  externalListingId?: string;
  externalUrl?: string;
  priceMinor: number;
  currency: "EGP" | "USD" | "SAR";
  salesCount: number;
  salesGrossMinor: number;
  lastError?: string;
  everPublished?: boolean;
  updatedAt: string;
}

export interface ChannelActionResult {
  ok: boolean;
  status: ChannelListingStatus;
  externalListingId?: string;
  externalUrl?: string;
  message: string;
  error?: string;
}

export interface ChannelSalesSyncResult {
  ok: boolean;
  salesCount: number;
  salesGrossMinor: number;
  currency: "EGP" | "USD" | "SAR";
  message: string;
  error?: string;
}

export interface ChannelValidationResult {
  ok: boolean;
  issues: string[];
}

export interface ChannelManualExport {
  buffer: Buffer;
  filename: string;
  contentType: string;
}

export interface ChannelAdapter {
  readonly id: ChannelId;
  readonly labelAr: string;
  readonly labelEn: string;
  readonly mode: "api" | "manual_export";
  readonly requiredEnvVars: string[];
  isConfigured(): boolean;
  getConnectionState(): ChannelConnectionState;
  validate(product: Product): ChannelValidationResult;
  createDraft(product: Product): Promise<ChannelActionResult>;
  publish(product: Product, existing?: ChannelListingRecord | null): Promise<ChannelActionResult>;
  update(product: Product, existing: ChannelListingRecord): Promise<ChannelActionResult>;
  unpublish(product: Product, existing: ChannelListingRecord): Promise<ChannelActionResult>;
  syncSales(product?: Product, existing?: ChannelListingRecord | null): Promise<ChannelSalesSyncResult>;
  buildManualExport?(product: Product): Promise<ChannelManualExport>;
}
