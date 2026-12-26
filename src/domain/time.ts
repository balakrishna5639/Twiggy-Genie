import { TIMEZONE_IST } from "./constants";

export interface ParsedOpenHours {
  openMinutes: number;
  closeMinutes: number;
  crossesMidnight: boolean;
}

const OPEN_HOURS_RE = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/;

export function parseOpenHours(openHours: string): ParsedOpenHours | null {
  const match = OPEN_HOURS_RE.exec(openHours.trim());
  if (!match) return null;
  const openH = Number(match[1]);
  const openM = Number(match[2]);
  const closeH = Number(match[3]);
  const closeM = Number(match[4]);
  if (
    openH < 0 ||
    openH > 23 ||
    openM < 0 ||
    openM > 59 ||
    closeH < 0 ||
    closeH > 24 ||
    closeM < 0 ||
    closeM > 59 ||
    (closeH === 24 && closeM > 0)
  ) {
    return null;
  }
  const openMinutes = openH * 60 + openM;
  const closeMinutes = closeH * 60 + closeM;
  return {
    openMinutes,
    closeMinutes,
    crossesMidnight: closeMinutes <= openMinutes,
  };
}

const istFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIMEZONE_IST,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function getIstClock(date: Date = new Date()): {
  minutes: number;
  formatted: string;
} {
  const parts = istFormatter.formatToParts(date);
  const rawHour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const hour = rawHour % 24;
  const formatted = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  return { minutes: hour * 60 + minute, formatted };
}

export function isWithinOpenHours(openHours: string, now: Date = new Date()): boolean {
  const parsed = parseOpenHours(openHours);
  if (!parsed) return false;
  const { minutes } = getIstClock(now);
  if (parsed.openMinutes === parsed.closeMinutes) {
    return true;
  }
  if (!parsed.crossesMidnight) {
    return minutes >= parsed.openMinutes && minutes < parsed.closeMinutes;
  }
  // Overnight window, e.g., 18:00-02:00
  return minutes >= parsed.openMinutes || minutes < parsed.closeMinutes;
}

/**
 * ENFORCE_OPEN_HOURS defaults to true.
 * Setting ENFORCE_OPEN_HOURS=false skips ONLY the wall-clock open_hours check; never is_open=false.
 */
export function isEnforceOpenHoursEnabled(
  envValue: string | undefined = process.env.ENFORCE_OPEN_HOURS
): boolean {
  if (envValue === undefined || envValue.trim() === "") return true;
  const normalized = envValue.trim().toLowerCase();
  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }
  return true;
}

export interface OpenEvaluation {
  isOpenNow: boolean;
  reason: "OPEN" | "CLOSED_BY_FLAG" | "OUTSIDE_OPEN_HOURS";
  istTime: string;
  enforceOpenHours: boolean;
}

export function evaluateRestaurantOpen(
  restaurant: { isOpen: boolean; openHours: string },
  now: Date = new Date(),
  enforceOpenHours: boolean = isEnforceOpenHoursEnabled()
): OpenEvaluation {
  const { formatted: istTime } = getIstClock(now);
  if (!restaurant.isOpen) {
    return {
      isOpenNow: false,
      reason: "CLOSED_BY_FLAG",
      istTime,
      enforceOpenHours,
    };
  }
  if (enforceOpenHours && !isWithinOpenHours(restaurant.openHours, now)) {
    return {
      isOpenNow: false,
      reason: "OUTSIDE_OPEN_HOURS",
      istTime,
      enforceOpenHours,
    };
  }
  return {
    isOpenNow: true,
    reason: "OPEN",
    istTime,
    enforceOpenHours,
  };
}
