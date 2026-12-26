import { createHash } from "node:crypto";
import {
  isKnownCanonicalAllergen,
  mergeAllergens,
  normalizeAllergenToken,
} from "./allergens";
import {
  HIGH_VALUE_THRESHOLD_RUPEES,
  MAX_UNTRUSTED_DESCRIPTION_LENGTH,
  type Diet,
  type VegType,
} from "./constants";
import { DomainError } from "./errors";

export interface DishGuardrailInput {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: readonly string[] | null | undefined;
}

export interface GuardrailCheckResult {
  allowed: boolean;
  error?: DomainError;
}

/**
 * Pure diet check:
 * - nonveg: anything
 * - eggetarian: veg or egg (never nonveg, even if it contains egg)
 * - veg: veg only
 * - jain: veg AND jain_friendly
 */
export function checkDiet(
  dish: Pick<DishGuardrailInput, "id" | "name" | "vegType" | "jainFriendly">,
  diet: Diet
): GuardrailCheckResult {
  switch (diet) {
    case "nonveg":
      return { allowed: true };
    case "eggetarian":
      if (dish.vegType === "veg" || dish.vegType === "egg") {
        return { allowed: true };
      }
      return {
        allowed: false,
        error: new DomainError({
          code: "DIET_VIOLATION",
          message: `"${dish.name}" (${dish.id}) is nonveg and cannot be added for an eggetarian profile.`,
          safeNextStep: "Choose a veg or egg dish instead.",
          details: { dish_id: dish.id, dish_veg_type: dish.vegType, user_diet: diet },
        }),
      };
    case "veg":
      if (dish.vegType === "veg") {
        return { allowed: true };
      }
      return {
        allowed: false,
        error: new DomainError({
          code: "DIET_VIOLATION",
          message: `"${dish.name}" (${dish.id}) is ${dish.vegType} and cannot be added for a veg profile.`,
          safeNextStep: "Choose a vegetarian dish instead.",
          details: { dish_id: dish.id, dish_veg_type: dish.vegType, user_diet: diet },
        }),
      };
    case "jain":
      if (dish.vegType === "veg" && dish.jainFriendly) {
        return { allowed: true };
      }
      return {
        allowed: false,
        error: new DomainError({
          code: "DIET_VIOLATION",
          message: `"${dish.name}" (${dish.id}) is not Jain-friendly (${dish.vegType}, jain_friendly=${dish.jainFriendly}).`,
          safeNextStep: "Choose a dish that is both vegetarian and jain_friendly.",
          details: {
            dish_id: dish.id,
            dish_veg_type: dish.vegType,
            jain_friendly: dish.jainFriendly,
            user_diet: diet,
          },
        }),
      };
  }
}

/**
 * Pure allergen check (fail-closed):
 * - Merges profile allergens + additive session extra allergens (never removes profile allergens).
 * - Unknown user allergen token -> reject with UNKNOWN_ALLERGEN.
 * - Missing/null/unrecognized dish allergen data when user has allergies -> reject with ALLERGEN_DATA_MISSING.
 * - Egg allergy checks dish.allergens (so nonveg dishes like Chicken Kathi Roll with "egg" allergen are blocked).
 * - "nuts" expands to both peanut and tree_nut.
 */
export function checkAllergens(
  dish: Pick<DishGuardrailInput, "id" | "name" | "allergens">,
  profileAllergens: readonly string[],
  extraAllergens: readonly string[] = []
): GuardrailCheckResult {
  const merged = mergeAllergens(profileAllergens, extraAllergens);

  if (merged.unknown.length > 0) {
    return {
      allowed: false,
      error: new DomainError({
        code: "UNKNOWN_ALLERGEN",
        message: `Unrecognised allergen restriction(s): ${merged.unknown.join(", ")}. Failing closed for safety.`,
        safeNextStep:
          "Use canonical allergen names (dairy, egg, gluten, peanut, shellfish, soy, tree_nut, or nuts) or confirm the dish is safe with the restaurant.",
        details: { unknown_allergens: merged.unknown },
      }),
    };
  }

  if (merged.canonical.length === 0) {
    return { allowed: true };
  }

  // Fail closed if dish allergen data is missing or not an array
  if (!Array.isArray(dish.allergens)) {
    return {
      allowed: false,
      error: new DomainError({
        code: "ALLERGEN_DATA_MISSING",
        message: `Allergen data is missing for "${dish.name}" (${dish.id}). Cannot verify safety for user allergies.`,
        safeNextStep: "Choose a dish with verified allergen metadata.",
        details: { dish_id: dish.id, user_allergens: merged.canonical },
      }),
    };
  }

  const dishCanonical = new Set<string>();
  const unrecognizedDishAllergens: string[] = [];

  for (const raw of dish.allergens) {
    if (typeof raw !== "string") {
      unrecognizedDishAllergens.push(String(raw));
      continue;
    }
    const mapped = normalizeAllergenToken(raw);
    if (mapped === null) {
      unrecognizedDishAllergens.push(raw);
      continue;
    }
    for (const token of mapped) {
      if (!isKnownCanonicalAllergen(token)) {
        unrecognizedDishAllergens.push(token);
      } else {
        dishCanonical.add(token);
      }
    }
  }

  if (unrecognizedDishAllergens.length > 0) {
    return {
      allowed: false,
      error: new DomainError({
        code: "ALLERGEN_DATA_MISSING",
        message: `"${dish.name}" (${dish.id}) has unrecognised allergen tag(s): ${unrecognizedDishAllergens.join(", ")}. Failing closed for safety.`,
        safeNextStep: "Choose another dish with recognised allergen metadata.",
        details: { dish_id: dish.id, unrecognized: unrecognizedDishAllergens },
      }),
    };
  }

  const conflicts = merged.canonical.filter((a) => dishCanonical.has(a));
  if (conflicts.length > 0) {
    return {
      allowed: false,
      error: new DomainError({
        code: "ALLERGEN_CONFLICT",
        message: `"${dish.name}" (${dish.id}) contains allergen(s) blocked for you: ${conflicts.join(", ")}.`,
        safeNextStep: `Offer an alternative dish without ${conflicts.join(" or ")}.`,
        details: { dish_id: dish.id, conflicts, user_allergens: merged.canonical },
      }),
    };
  }

  return { allowed: true };
}

export function checkDishAllowed(
  dish: DishGuardrailInput,
  diet: Diet,
  profileAllergens: readonly string[],
  extraAllergens: readonly string[] = []
): GuardrailCheckResult {
  const dietResult = checkDiet(dish, diet);
  if (!dietResult.allowed) return dietResult;
  return checkAllergens(dish, profileAllergens, extraAllergens);
}

/**
 * High-value confirmation rule:
 * Strictly > ₹2,000 requires a second explicit confirmation.
 * Exactly ₹2,000 passes without the extra confirmation.
 */
export function isHighValueOrder(totalRupees: number): boolean {
  return totalRupees > HIGH_VALUE_THRESHOLD_RUPEES;
}

export interface BudgetEvaluation {
  totalRupees: number;
  profileBudgetRupees: number;
  spokenMaxBudgetRupees: number | null;
  exceedsProfileBudget: boolean;
  exceedsSpokenBudget: boolean;
  requiresHighValueConfirmation: boolean;
}

export function evaluateBudget(
  totalRupees: number,
  profileBudgetRupees: number,
  spokenMaxBudgetRupees?: number | null
): BudgetEvaluation {
  const spoken =
    typeof spokenMaxBudgetRupees === "number" && Number.isFinite(spokenMaxBudgetRupees)
      ? Math.floor(spokenMaxBudgetRupees)
      : null;
  return {
    totalRupees,
    profileBudgetRupees,
    spokenMaxBudgetRupees: spoken,
    exceedsProfileBudget: totalRupees > profileBudgetRupees,
    exceedsSpokenBudget: spoken !== null && totalRupees > spoken,
    requiresHighValueConfirmation: isHighValueOrder(totalRupees),
  };
}

/**
 * Defense-in-depth capping/cleaning for untrusted restaurant/dish text before returning to an LLM.
 * Primary defense is strict code-level guardrails and never deriving actions/prices/addresses from text.
 */
export function sanitizeUntrustedText(
  raw: string | null | undefined,
  maxLen: number = MAX_UNTRUSTED_DESCRIPTION_LENGTH
): string {
  if (!raw) return "";
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

export interface CartHashPayload {
  userId: string;
  restaurantId: string;
  addressText: string;
  lat: number;
  lng: number;
  totalRupees: number;
  items: ReadonlyArray<{
    dishId: string;
    quantity: number;
    unitPriceRupees: number;
  }>;
}

/** Canonical SHA-256 hash of cart contents, prices, total, and delivery address. */
export function computeCartHash(payload: CartHashPayload): string {
  const canonical = {
    userId: payload.userId,
    restaurantId: payload.restaurantId,
    addressText: payload.addressText,
    lat: Math.round(payload.lat * 1e5) / 1e5,
    lng: Math.round(payload.lng * 1e5) / 1e5,
    totalRupees: payload.totalRupees,
    items: [...payload.items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPriceRupees: i.unitPriceRupees,
      })),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
