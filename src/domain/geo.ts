import { DELIVERY_SPEED_KMH, TRAVEL_HANDOFF_MINUTES } from "./constants";

const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Great-circle distance in kilometers between two lat/lng points. */
export function haversineDistanceKm(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): number {
  const dLat = toRadians(toLat - fromLat);
  const dLng = toRadians(toLng - fromLng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(fromLat)) *
      Math.cos(toRadians(toLat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Single ETA calculation used across search, menu, order preview, and tracking.
 * ETA = prepMinutes + ceil(distanceKm / (20 km/h)) + 4-minute handoff buffer (when distance > 0).
 */
export function computeEtaMinutes(
  prepMinutes: number,
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): number {
  const distanceKm = haversineDistanceKm(fromLat, fromLng, toLat, toLng);
  const minutesPerKm = 60 / DELIVERY_SPEED_KMH;
  const travelMinutes = distanceKm > 0 ? Math.ceil(distanceKm * minutesPerKm) + TRAVEL_HANDOFF_MINUTES : 0;
  return Math.max(1, Math.ceil(prepMinutes) + travelMinutes);
}

export function roundDistanceKm(distanceKm: number): number {
  return Math.round(distanceKm * 100) / 100;
}
