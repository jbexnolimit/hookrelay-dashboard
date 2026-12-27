import { describe, expect, it } from "vitest";
import { isHealthSnapshotStale } from "../lib/control-room-health";

describe("isHealthSnapshotStale", () => {
  const now = Date.parse("2026-12-27T00:00:00.000Z");

  it("accepts a recent snapshot", () => {
    expect(
      isHealthSnapshotStale("2026-12-26T23:59:30.000Z", now),
    ).toBe(false);
  });

  it("accepts a snapshot exactly at the freshness threshold", () => {
    expect(
      isHealthSnapshotStale("2026-12-26T23:59:00.000Z", now),
    ).toBe(false);
  });

  it("flags a snapshot older than the freshness threshold", () => {
    expect(
      isHealthSnapshotStale("2026-12-26T23:58:59.999Z", now),
    ).toBe(true);
  });

  it("flags missing or invalid timestamps", () => {
    expect(isHealthSnapshotStale(null, now)).toBe(true);
    expect(isHealthSnapshotStale("", now)).toBe(true);
    expect(isHealthSnapshotStale("not-a-timestamp", now)).toBe(true);
  });

  it("does not flag a future timestamp caused by clock skew", () => {
    expect(
      isHealthSnapshotStale("2026-12-27T00:00:30.000Z", now),
    ).toBe(false);
  });

  it("supports a custom freshness threshold", () => {
    expect(
      isHealthSnapshotStale("2026-12-26T23:59:50.000Z", now, 5),
    ).toBe(true);
    expect(
      isHealthSnapshotStale("2026-12-26T23:59:50.000Z", now, 15),
    ).toBe(false);
  });

  it("treats invalid clock or threshold inputs as untrusted", () => {
    expect(
      isHealthSnapshotStale("2026-12-26T23:59:30.000Z", Number.NaN),
    ).toBe(true);
    expect(
      isHealthSnapshotStale("2026-12-26T23:59:30.000Z", now, -1),
    ).toBe(true);
  });
});
