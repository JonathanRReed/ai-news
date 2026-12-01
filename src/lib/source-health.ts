export type SourceHealthState = "healthy" | "stale" | "failing" | "pending" | "inactive";

// The scheduled collector runs every six hours. Two missed checks are overdue.
export const SOURCE_CHECK_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function displayedSourceHealth(
  health: SourceHealthState,
  lastSuccess: string | null,
  now = Date.now(),
): SourceHealthState {
  if (health !== "healthy") return health;
  const timestamp = lastSuccess ? Date.parse(lastSuccess) : NaN;
  if (!Number.isFinite(timestamp) || timestamp > now + 5 * 60 * 1000) return "pending";
  return now - timestamp > SOURCE_CHECK_MAX_AGE_MS ? "stale" : "healthy";
}

export type ReceiptStatus = SourceHealthState | "check_failed";

// The database reports "failing" only after three failed checks in a row. A source
// card still shows one failed check so a recent success cannot hide it.
export function receiptStatus(health: SourceHealthState, consecutiveFailures: number): ReceiptStatus {
  if (health === "inactive" || health === "failing") return health;
  return consecutiveFailures > 0 ? "check_failed" : health;
}

// A feed can fetch fine and still be old. The card shows its newest item date by the status.
export function newestItemDate(value: string | null): string {
  const timestamp = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(timestamp)) return "not recorded";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(timestamp));
}
