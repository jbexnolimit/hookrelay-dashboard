import { describe, expect, it } from "vitest";
import { isExhaustedDelivery } from "../lib/delivery-diagnostics";

describe("isExhaustedDelivery", () => {
  it("matches a failed delivery at its exact attempt limit", () => {
    expect(isExhaustedDelivery("failed", 5, 5)).toBe(true);
  });

  it("matches a failed delivery beyond its attempt limit", () => {
    expect(isExhaustedDelivery("failed", 6, 5)).toBe(true);
  });

  it("excludes failed deliveries with attempts remaining", () => {
    expect(isExhaustedDelivery("failed", 4, 5)).toBe(false);
  });

  it("excludes non-failed deliveries even at the attempt limit", () => {
    expect(isExhaustedDelivery("processing", 5, 5)).toBe(false);
    expect(isExhaustedDelivery("delivered", 5, 5)).toBe(false);
  });
});
