export function appendCacheBuster(
  url: string | null | undefined,
  version: number | string,
): string {
  if (!url) return "";
  if (url.startsWith("data:") || url.startsWith("blob:")) return url;
  const cleaned = url
    .replace(/([?&])t=\d+(&?)/g, (_, p1, p2) =>
      p1 === "?" && p2 ? "?" : p2 ? p1 : "",
    )
    .replace(/[?&]$/, "");
  const separator = cleaned.includes("?") ? "&" : "?";
  return `${cleaned}${separator}t=${version}`;
}

export function cleanS3AssetUrl(url: string): string {
  if (!url || url.startsWith("data:") || url.startsWith("blob:")) return url;
  try {
    const base =
      typeof window !== "undefined" ? window.location.origin : "http://localhost";
    const parsed = new URL(url, base);
    parsed.searchParams.delete("t");
    parsed.searchParams.delete("v");
    parsed.searchParams.delete("assetVersion");
    if (url.startsWith("/")) {
      return `${parsed.pathname}${parsed.search}`;
    }
    return parsed.toString();
  } catch {
    return url
      .replace(/([?&])(t|v|assetVersion)=[^&]*(&?)/g, (_, p1, _k, p3) =>
        p1 === "?" && p3 ? "?" : p3 ? p1 : "",
      )
      .replace(/[?&]$/, "");
  }
}
