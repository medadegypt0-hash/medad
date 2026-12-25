export interface RouteSeoMeta {
  title: string;
  description: string;
  canonical?: string;
  ogImage?: string;
}

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  if (!content) return;
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(href: string): void {
  if (!href) return;
  let el = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

export function applyDocumentSeo(meta: RouteSeoMeta): void {
  if (typeof document === "undefined") return;
  document.title = meta.title;
  upsertMeta("name", "description", meta.description);
  upsertMeta("property", "og:title", meta.title);
  upsertMeta("property", "og:description", meta.description);
  upsertMeta("name", "twitter:title", meta.title);
  upsertMeta("name", "twitter:description", meta.description);
  const canonical =
    meta.canonical ||
    (typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "");
  if (canonical) {
    upsertCanonical(canonical);
    upsertMeta("property", "og:url", canonical);
  }
  if (meta.ogImage) {
    upsertMeta("property", "og:image", meta.ogImage);
    upsertMeta("name", "twitter:image", meta.ogImage);
  }
}
