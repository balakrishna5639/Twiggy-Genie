export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const CANONICAL_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;
export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

export const ORDER_FORWARD_FLOW = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;
export type ActiveOrderStatus = (typeof ORDER_FORWARD_FLOW)[number];

export const ORDER_STATUSES = [...ORDER_FORWARD_FLOW, "CANCELLED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const CANCELLABLE_STATUSES: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
];

/**
 * Total strictly above ₹2,000 requires a second explicit confirmation.
 * Exactly ₹2,000 passes without the extra acknowledgement.
 */
export const HIGH_VALUE_THRESHOLD_RUPEES = 2000;

export const CONFIRMATION_TTL_MINUTES = 5;
export const DEFAULT_BUDGET_RUPEES = 500;
export const TOKEN_TTL_DAYS = 30;
export const TIMEZONE_IST = "Asia/Kolkata";

/**
 * Documented ETA constants used by the single computeEtaMinutes helper.
 * Average urban rider speed: 20 km/h (3 minutes per km) + 4-minute pickup/handoff buffer.
 */
export const DELIVERY_SPEED_KMH = 20;
export const TRAVEL_HANDOFF_MINUTES = 4;

/** Maximum length when surfacing untrusted restaurant descriptions to models. */
export const MAX_UNTRUSTED_DESCRIPTION_LENGTH = 240;

/** Max tool steps per Genie chat turn. */
export const MAX_AGENT_STEPS = 8;

/**
 * Timestamp-derived order simulator durations (seconds since order placed_at).
 * Persisted via placed_at so status always survives server restarts.
 */
export const SIMULATOR_STAGE_SECONDS = {
  ACCEPTED: 20,
  PREPARING: 60,
  OUT_FOR_DELIVERY: 150,
  DELIVERED: 270,
} as const;

export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;
export type SupportedCity = (typeof CITIES)[number];

export const CITY_DEFAULTS: Record<
  SupportedCity,
  { lat: number; lng: number; address: string }
> = {
  Bengaluru: {
    lat: 12.9716,
    lng: 77.5946,
    address: "MG Road, Bengaluru, Karnataka",
  },
  Mumbai: {
    lat: 19.076,
    lng: 72.8777,
    address: "Bandra Kurla Complex, Mumbai, Maharashtra",
  },
  Delhi: {
    lat: 28.6139,
    lng: 77.209,
    address: "Connaught Place, New Delhi, Delhi",
  },
  Hyderabad: {
    lat: 17.385,
    lng: 78.4867,
    address: "Banjara Hills, Hyderabad, Telangana",
  },
  Chennai: {
    lat: 13.0827,
    lng: 80.2707,
    address: "T. Nagar, Chennai, Tamil Nadu",
  },
  Pune: {
    lat: 18.5204,
    lng: 73.8567,
    address: "Shivajinagar, Pune, Maharashtra",
  },
};

export function resolveCityDefaults(city: string): {
  city: string;
  lat: number;
  lng: number;
  address: string;
} {
  const normalized = city.trim().toLowerCase();
  const match = CITIES.find((c) => c.toLowerCase() === normalized);
  if (match) {
    return { city: match, ...CITY_DEFAULTS[match] };
  }
  const fallback = CITY_DEFAULTS.Bengaluru;
  return {
    city: city.trim() || "Bengaluru",
    lat: fallback.lat,
    lng: fallback.lng,
    address: city.trim() ? `${city.trim()}, India` : fallback.address,
  };
}
