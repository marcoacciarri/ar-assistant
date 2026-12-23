/** The next midnight UTC (when the daily limits and Cloudflare's own allowance start again), as a local clock time. */
export function nextUtcMidnight() {
  const now = new Date();
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(reset);
}
