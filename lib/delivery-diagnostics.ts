/**
 * Whether a delivery has exhausted its configured attempt allowance.
 * This is a diagnostic predicate only; it does not authorize a retry.
 */
export function isExhaustedDelivery(
  status: string,
  attemptCount: number,
  maxAttempts: number,
): boolean {
  return (
    status.toLowerCase() === "failed" &&
    attemptCount >= maxAttempts
  );
}
