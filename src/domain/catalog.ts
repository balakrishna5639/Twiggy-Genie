import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { dishes, restaurants } from "@/db/schema";
import { mergeAllergens } from "./allergens";
import type { AuthenticatedUser } from "./auth";
import { DomainError } from "./errors";
import { computeEtaMinutes, haversineDistanceKm, roundDistanceKm } from "./geo";
import { checkDishAllowed, sanitizeUntrustedText } from "./guardrails";
import { evaluateRestaurantOpen, isEnforceOpenHoursEnabled } from "./time";

export interface SearchRestaurantsParams {
  query?: string;
  city?: string;
  cuisine?: string;
  veg_only?: boolean;
  max_price?: number;
  max_spice?: number;
  min_spice?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  open_only?: boolean;
  extra_allergens?: string[];
  limit?: number;
  offset?: number;
}

export async function searchRestaurants(
  user: AuthenticatedUser,
  params: SearchRestaurantsParams,
  options?: { now?: Date; enforceOpenHours?: boolean; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();
  const enforceOpenHours = options?.enforceOpenHours ?? isEnforceOpenHoursEnabled();

  const city = (params.city?.trim() || user.city).trim();
  const openOnly = params.open_only ?? true;
  const limit = Math.min(Math.max(params.limit ?? 10, 1), 50);
  const offset = Math.max(params.offset ?? 0, 0);

  const mergedAllergens = mergeAllergens(user.allergens, params.extra_allergens ?? []);
  const appliedAllergens = [
    ...new Set([...mergedAllergens.canonical, ...mergedAllergens.unknown]),
  ].sort();

  // Query all open-candidate restaurants in city once so we can also report available cuisines on 0 matches.
  const allCityRestaurants = await db
    .select({ cuisine: restaurants.cuisine, isOpen: restaurants.isOpen, openHours: restaurants.openHours })
    .from(restaurants)
    .where(sql`lower(${restaurants.city}) = lower(${city})`);
  const availableCuisines = [
    ...new Set(
      allCityRestaurants
        .filter(
          (r) =>
            !openOnly ||
            evaluateRestaurantOpen({ isOpen: r.isOpen, openHours: r.openHours }, now, enforceOpenHours).isOpenNow
        )
        .map((r) => r.cuisine)
    ),
  ].sort();

  const conditions = [sql`lower(${restaurants.city}) = lower(${city})`];
  if (params.cuisine?.trim()) {
    conditions.push(sql`lower(${restaurants.cuisine}) = lower(${params.cuisine.trim()})`);
  }
  if (params.min_rating !== undefined) {
    conditions.push(sql`${restaurants.rating} >= ${params.min_rating}`);
  }

  const rRows = await db
    .select()
    .from(restaurants)
    .where(and(...conditions));

  if (rRows.length === 0) {
    const hint = params.cuisine
      ? `No ${params.cuisine} restaurants in ${city}. Available cuisines in ${city}: ${availableCuisines.join(", ") || "none"}. Do not retry the same cuisine search; inform the user and offer an available cuisine.`
      : `No restaurants found in ${city}. Do not retry with identical filters.`;
    return {
      total: 0,
      count: 0,
      offset,
      has_more: false,
      city,
      applied_diet: user.diet,
      applied_allergens: appliedAllergens,
      enforce_open_hours: enforceOpenHours,
      available_cuisines_in_city: availableCuisines,
      hint,
      restaurants: [],
    };
  }

  const rIds = rRows.map((r) => r.id);
  const dRows = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.restaurantId, rIds));

  const dishesByRestaurant = new Map<string, (typeof dishes.$inferSelect)[]>();
  for (const dish of dRows) {
    const list = dishesByRestaurant.get(dish.restaurantId) ?? [];
    list.push(dish);
    dishesByRestaurant.set(dish.restaurantId, list);
  }

  const queryLower = params.query?.trim().toLowerCase() ?? "";
  const effectiveDiet =
    params.veg_only && user.diet === "nonveg"
      ? "veg"
      : params.veg_only && user.diet === "eggetarian"
        ? "veg"
        : user.diet;

  const matched = [];

  for (const r of rRows) {
    const openEval = evaluateRestaurantOpen(
      { isOpen: r.isOpen, openHours: r.openHours },
      now,
      enforceOpenHours
    );
    if (openOnly && !openEval.isOpenNow) continue;

    const distanceKm = roundDistanceKm(
      haversineDistanceKm(r.lat, r.lng, user.lat, user.lng)
    );
    const rDishes = dishesByRestaurant.get(r.id) ?? [];

    // Match cuisine or dish name strictly for food queries.
    // Do NOT treat restaurant name alone as a dish match (e.g. "Biryani Express 31" serves Desserts, not Biryani).
    const cuisineMatches =
      !queryLower || r.cuisine.toLowerCase().includes(queryLower);

    const compatibleDishes = rDishes
      .map((d) => {
        const eta = computeEtaMinutes(d.prepMinutes, r.lat, r.lng, user.lat, user.lng);
        return { dish: d, eta };
      })
      .filter(({ dish, eta }) => {
        const allowed = checkDishAllowed(
          {
            id: dish.id,
            name: dish.name,
            vegType: dish.vegType,
            jainFriendly: dish.jainFriendly,
            allergens: dish.allergens,
          },
          effectiveDiet,
          user.allergens,
          params.extra_allergens ?? []
        );
        if (!allowed.allowed) return false;
        if (params.max_price !== undefined && dish.priceRupees > params.max_price) {
          return false;
        }
        if (params.max_spice !== undefined && dish.spiceLevel > params.max_spice) {
          return false;
        }
        if (params.min_spice !== undefined && dish.spiceLevel < params.min_spice) {
          return false;
        }
        if (params.max_eta_minutes !== undefined && eta > params.max_eta_minutes) {
          return false;
        }
        if (queryLower && !cuisineMatches) {
          return dish.name.toLowerCase().includes(queryLower);
        }
        return true;
      });

    // Exclude restaurants with zero matching dishes when any dish-level filter or dish query is active
    const hasDishFilter =
      params.max_price !== undefined ||
      params.max_spice !== undefined ||
      params.min_spice !== undefined ||
      params.max_eta_minutes !== undefined ||
      params.veg_only === true ||
      user.diet !== "nonveg" ||
      appliedAllergens.length > 0 ||
      (queryLower.length > 0 && !cuisineMatches);

    if (hasDishFilter && compatibleDishes.length === 0) continue;
    if (queryLower && !cuisineMatches && compatibleDishes.length === 0) continue;

    compatibleDishes.sort((a, b) => a.eta - b.eta || b.dish.rating - a.dish.rating);
    const minEta =
      compatibleDishes.length > 0
        ? compatibleDishes[0].eta
        : rDishes.length > 0
          ? Math.min(
              ...rDishes.map((d) =>
                computeEtaMinutes(d.prepMinutes, r.lat, r.lng, user.lat, user.lng)
              )
            )
          : computeEtaMinutes(15, r.lat, r.lng, user.lat, user.lng);

    matched.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      price_band: r.priceBand,
      open_hours: r.openHours,
      timezone: r.timezone,
      is_open: r.isOpen,
      is_open_now: openEval.isOpenNow,
      open_status_reason: openEval.reason,
      distance_km: distanceKm,
      min_eta_minutes: minEta,
      matching_dish_count: compatibleDishes.length,
      sample_dishes: compatibleDishes.slice(0, 4).map(({ dish, eta }) => ({
        id: dish.id,
        name: dish.name,
        price: dish.priceRupees,
        veg_type: dish.vegType,
        jain_friendly: dish.jainFriendly,
        spice_level: dish.spiceLevel,
        allergens: dish.allergens,
        eta_minutes: eta,
      })),
      // Surfaced strictly as capped untrusted data; never used in business logic.
      untrusted_description: sanitizeUntrustedText(r.description),
    });
  }

  matched.sort((a, b) => {
    if (a.is_open_now !== b.is_open_now) return a.is_open_now ? -1 : 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.min_eta_minutes - b.min_eta_minutes;
  });

  const page = matched.slice(offset, offset + limit);
  const nextOffset = offset + page.length;
  const hasMore = matched.length > nextOffset;

  return {
    total: matched.length,
    count: page.length,
    offset,
    has_more: hasMore,
    ...(hasMore ? { next_offset: nextOffset } : {}),
    city,
    applied_diet: effectiveDiet,
    applied_allergens: appliedAllergens,
    enforce_open_hours: enforceOpenHours,
    ...(matched.length === 0
      ? {
          available_cuisines_in_city: availableCuisines,
          hint: `No open restaurants in ${city} match your query/filters. Available cuisines in ${city}: ${availableCuisines.join(", ") || "none"}. Do not repeat the same search; inform the user and offer available options.`,
        }
      : {}),
    restaurants: page,
  };
}

export interface GetMenuParams {
  restaurant_id: string;
  query?: string;
  max_price?: number;
  max_spice?: number;
  min_spice?: number;
  max_eta_minutes?: number;
  compatible_only?: boolean;
  extra_allergens?: string[];
}

export async function getMenu(
  user: AuthenticatedUser,
  params: GetMenuParams,
  options?: { now?: Date; enforceOpenHours?: boolean; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();
  const enforceOpenHours = options?.enforceOpenHours ?? isEnforceOpenHoursEnabled();

  const [r] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, params.restaurant_id.trim().toUpperCase()))
    .limit(1);

  if (!r) {
    throw new DomainError({
      code: "NOT_FOUND",
      message: `Restaurant "${params.restaurant_id}" was not found.`,
      safeNextStep: "Call search_restaurants to get valid restaurant IDs (e.g. R001).",
    });
  }

  const openEval = evaluateRestaurantOpen(
    { isOpen: r.isOpen, openHours: r.openHours },
    now,
    enforceOpenHours
  );
  const distanceKm = roundDistanceKm(
    haversineDistanceKm(r.lat, r.lng, user.lat, user.lng)
  );
  const mergedAllergens = mergeAllergens(user.allergens, params.extra_allergens ?? []);
  const appliedAllergens = [
    ...new Set([...mergedAllergens.canonical, ...mergedAllergens.unknown]),
  ].sort();

  const dRows = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, r.id));

  const queryLower = params.query?.trim().toLowerCase() ?? "";

  const mappedDishes = dRows
    .map((d) => {
      const eta = computeEtaMinutes(d.prepMinutes, r.lat, r.lng, user.lat, user.lng);
      const check = checkDishAllowed(
        {
          id: d.id,
          name: d.name,
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          allergens: d.allergens,
        },
        user.diet,
        user.allergens,
        params.extra_allergens ?? []
      );
      return {
        id: d.id,
        restaurant_id: d.restaurantId,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.priceRupees,
        prep_minutes: d.prepMinutes,
        eta_minutes: eta,
        rating: d.rating,
        compatible: check.allowed,
        ...(check.error
          ? {
              block_reason_code: check.error.code,
              block_reason: check.error.message,
            }
          : {}),
      };
    })
    .filter((d) => {
      if (params.compatible_only && !d.compatible) return false;
      if (queryLower && !d.name.toLowerCase().includes(queryLower)) return false;
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      if (params.max_spice !== undefined && d.spice_level > params.max_spice) return false;
      if (params.min_spice !== undefined && d.spice_level < params.min_spice) return false;
      if (params.max_eta_minutes !== undefined && d.eta_minutes > params.max_eta_minutes) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.compatible !== b.compatible) return a.compatible ? -1 : 1;
      return b.rating - a.rating || a.price - b.price;
    });

  return {
    restaurant: {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      price_band: r.priceBand,
      open_hours: r.openHours,
      timezone: r.timezone,
      is_open: r.isOpen,
      is_open_now: openEval.isOpenNow,
      open_status_reason: openEval.reason,
      distance_km: distanceKm,
      untrusted_description: sanitizeUntrustedText(r.description),
    },
    applied_diet: user.diet,
    applied_allergens: appliedAllergens,
    total_dishes: mappedDishes.length,
    dishes: mappedDishes,
  };
}
