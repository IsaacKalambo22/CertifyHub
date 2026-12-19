/** User-facing copy shared by the identity actions. */
export function tooManyAttempts(retryAfterSeconds: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  if (minutes > 120) return `Too many attempts. Try again in ${Math.ceil(minutes / 60)} hours.`;
  return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
