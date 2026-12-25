import { EtsyChannelAdapter } from "./etsy.ts";
import { GumroadChannelAdapter } from "./gumroad.ts";
import { KdpChannelAdapter } from "./kdp.ts";
import { SallaChannelAdapter } from "./salla.ts";
import type { ChannelAdapter, ChannelId } from "./types.ts";

export * from "./types.ts";

const ADAPTERS: Record<Exclude<ChannelId, "midad">, ChannelAdapter> = {
  etsy: new EtsyChannelAdapter(),
  salla: new SallaChannelAdapter(),
  gumroad: new GumroadChannelAdapter(),
  kdp: new KdpChannelAdapter(),
};

export function getChannelAdapter(channel: string): ChannelAdapter | null {
  if (channel in ADAPTERS) {
    return ADAPTERS[channel as Exclude<ChannelId, "midad">];
  }
  return null;
}

export function listChannelAdapters(): ChannelAdapter[] {
  return [ADAPTERS.etsy, ADAPTERS.salla, ADAPTERS.gumroad, ADAPTERS.kdp];
}

export function getChannelsStatusSummary() {
  return listChannelAdapters().map((a) => ({
    id: a.id,
    labelAr: a.labelAr,
    labelEn: a.labelEn,
    mode: a.mode,
    configured: a.isConfigured(),
    connectionState: a.getConnectionState(),
    statusLabelAr:
      a.getConnectionState() === "connected"
        ? "متصل"
        : a.getConnectionState() === "manual_export"
          ? "تصدير يدوي"
          : "غير متصل",
    requiredEnvVars: a.requiredEnvVars,
  }));
}
