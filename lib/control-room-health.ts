const DEFAULT_MAX_AGE_SECONDS = 60;

export function isHealthSnapshotStale(
  generatedAt: string | null | undefined,
  nowMs: number = Date.now(),
  maxAgeSeconds: number = DEFAULT_MAX_AGE_SECONDS,
): boolean {
  if (!generatedAt || !Number.isFinite(nowMs) || !Number.isFinite(maxAgeSeconds) || maxAgeSeconds < 0) {
    return true;
  }

  const generatedAtMs = new Date(generatedAt).getTime();
  if (!Number.isFinite(generatedAtMs)) {
    return true;
  }

  // Clamp negative age to zero to tolerate minor clock skew.
  const ageMs = Math.max(0, nowMs - generatedAtMs);
  return ageMs > maxAgeSeconds * 1000;
}
