/** Only same-site absolute paths are allowed as post-login destinations (no open redirects). */
export function safeCallbackPath(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  // Browsers drop tabs and newlines and read "\\" as "/", so "/\t/host" or "/\\host" would leave the site.
  if (/[\p{Cc}\\]/u.test(value)) return fallback;
  return value;
}
