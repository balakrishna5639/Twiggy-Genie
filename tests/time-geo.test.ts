import { describe, expect, it } from "vitest";
import { computeEtaMinutes, haversineDistanceKm } from "@/domain/geo";
import {
  assertValidOrderTransition,
  deriveSimulatedStatus,
  remainingEtaMinutes,
} from "@/domain/simulator";
import {
  evaluateRestaurantOpen,
  isEnforceOpenHoursEnabled,
  isWithinOpenHours,
} from "@/domain/time";

describe("opening hours (IST & overnight wraparound)", () => {
  it("handles standard 10:00-23:00 hours in Asia/Kolkata", () => {
    // 10:00 IST = 04:30 UTC
    expect(isWithinOpenHours("10:00-23:00", new Date("2026-12-26T04:30:00Z"))).toBe(true);
    // 22:59 IST = 17:29 UTC
    expect(isWithinOpenHours("10:00-23:00", new Date("2026-12-26T17:29:00Z"))).toBe(true);
    // 23:00 IST = 17:30 UTC (closed)
    expect(isWithinOpenHours("10:00-23:00", new Date("2026-12-26T17:30:00Z"))).toBe(false);
    // 09:59 IST = 04:29 UTC (closed)
    expect(isWithinOpenHours("10:00-23:00", new Date("2026-12-26T04:29:00Z"))).toBe(false);
  });

  it("handles overnight 18:00-02:00 hours crossing midnight in IST", () => {
    // 17:43 IST = 12:13 UTC (closed)
    expect(isWithinOpenHours("18:00-02:00", new Date("2026-12-26T12:13:00Z"))).toBe(false);
    // 18:00 IST = 12:30 UTC (open)
    expect(isWithinOpenHours("18:00-02:00", new Date("2026-12-26T12:30:00Z"))).toBe(true);
    // 01:30 IST = 20:00 UTC previous day (open)
    expect(isWithinOpenHours("18:00-02:00", new Date("2026-12-26T20:00:00Z"))).toBe(true);
    // 02:00 IST = 20:30 UTC previous day (closed)
    expect(isWithinOpenHours("18:00-02:00", new Date("2026-12-26T20:30:00Z"))).toBe(false);
  });

  it("ENFORCE_OPEN_HOURS skips ONLY hours check, never is_open=false", () => {
    expect(isEnforceOpenHoursEnabled(undefined)).toBe(true);
    expect(isEnforceOpenHoursEnabled("true")).toBe(true);
    expect(isEnforceOpenHoursEnabled("false")).toBe(false);

    const lateNight = new Date("2026-12-26T21:00:00Z"); // 02:30 IST
    // Open flag + outside hours: blocked when enforce=true, allowed when enforce=false
    expect(
      evaluateRestaurantOpen({ isOpen: true, openHours: "10:00-23:00" }, lateNight, true)
    ).toMatchObject({ isOpenNow: false, reason: "OUTSIDE_OPEN_HOURS" });

    expect(
      evaluateRestaurantOpen({ isOpen: true, openHours: "10:00-23:00" }, lateNight, false)
    ).toMatchObject({ isOpenNow: true, reason: "OPEN" });

    // Closed flag: ALWAYS blocked, even when enforceOpenHours=false
    expect(
      evaluateRestaurantOpen({ isOpen: false, openHours: "10:00-23:00" }, lateNight, false)
    ).toMatchObject({ isOpenNow: false, reason: "CLOSED_BY_FLAG" });
  });
});

describe("haversine distance & ETA", () => {
  it("returns 0 km and prep time when coordinates are identical", () => {
    expect(haversineDistanceKm(12.9716, 77.5946, 12.9716, 77.5946)).toBe(0);
    expect(computeEtaMinutes(15, 12.9716, 77.5946, 12.9716, 77.5946)).toBe(15);
  });

  it("computes consistent positive ETA for Bengaluru restaurant-to-center distance", () => {
    const km = haversineDistanceKm(13.04221, 77.61355, 12.9716, 77.5946);
    expect(km).toBeGreaterThan(7);
    expect(km).toBeLessThan(9);
    const eta = computeEtaMinutes(10, 13.04221, 77.61355, 12.9716, 77.5946);
    // 10 prep + ceil(8.1 * 3) + 4 handoff = 39
    expect(eta).toBeGreaterThanOrEqual(36);
    expect(eta).toBeLessThanOrEqual(42);
  });
});

describe("order lifecycle & simulator", () => {
  it("allows only single-step forward transitions", () => {
    expect(() => assertValidOrderTransition("PLACED", "ACCEPTED")).not.toThrow();
    expect(() => assertValidOrderTransition("ACCEPTED", "PREPARING")).not.toThrow();
    expect(() => assertValidOrderTransition("PREPARING", "OUT_FOR_DELIVERY")).not.toThrow();
    expect(() => assertValidOrderTransition("OUT_FOR_DELIVERY", "DELIVERED")).not.toThrow();
  });

  it("rejects skips and reversals", () => {
    expect(() => assertValidOrderTransition("PLACED", "PREPARING")).toThrow();
    expect(() => assertValidOrderTransition("PLACED", "DELIVERED")).toThrow();
    expect(() => assertValidOrderTransition("PREPARING", "ACCEPTED")).toThrow();
    expect(() => assertValidOrderTransition("DELIVERED", "PLACED")).toThrow();
  });

  it("allows cancellation only in PLACED or ACCEPTED", () => {
    expect(() => assertValidOrderTransition("PLACED", "CANCELLED")).not.toThrow();
    expect(() => assertValidOrderTransition("ACCEPTED", "CANCELLED")).not.toThrow();
    expect(() => assertValidOrderTransition("PREPARING", "CANCELLED")).toThrow();
    expect(() => assertValidOrderTransition("OUT_FOR_DELIVERY", "CANCELLED")).toThrow();
    expect(() => assertValidOrderTransition("DELIVERED", "CANCELLED")).toThrow();
  });

  it("derives status purely from elapsed time so simulator survives restarts", () => {
    const placedAt = new Date("2026-12-26T10:00:00Z");
    expect(deriveSimulatedStatus("PLACED", placedAt, new Date("2026-12-26T10:00:10Z"))).toEqual({
      targetStatus: "PLACED",
      intermediateStatuses: [],
    });
    expect(deriveSimulatedStatus("PLACED", placedAt, new Date("2026-12-26T10:01:30Z"))).toEqual({
      targetStatus: "PREPARING",
      intermediateStatuses: ["ACCEPTED", "PREPARING"],
    });
    expect(deriveSimulatedStatus("PLACED", placedAt, new Date("2026-12-26T10:10:00Z"))).toEqual({
      targetStatus: "DELIVERED",
      intermediateStatuses: ["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"],
    });
    expect(remainingEtaMinutes("DELIVERED", 30, placedAt, new Date("2026-12-26T10:10:00Z"))).toBe(0);
  });
});
