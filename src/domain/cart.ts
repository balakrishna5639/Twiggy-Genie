import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { cartItems, carts, dishes, orderConfirmations, restaurants } from "@/db/schema";
import { getUserById, type AuthenticatedUser } from "./auth";
import { DomainError } from "./errors";
import { computeEtaMinutes } from "./geo";
import { checkDishAllowed, isHighValueOrder } from "./guardrails";
import { evaluateRestaurantOpen, isEnforceOpenHoursEnabled } from "./time";

export async function invalidateConfirmationsForUser(
  userId: string,
  db: AppDatabase = getDb()
): Promise<void> {
  await db
    .update(orderConfirmations)
    .set({ invalidatedAt: new Date() })
    .where(
      and(
        eq(orderConfirmations.userId, userId),
        isNull(orderConfirmations.usedAt),
        isNull(orderConfirmations.invalidatedAt)
      )
    );
}

export async function viewCart(
  user: AuthenticatedUser,
  options?: { now?: Date; enforceOpenHours?: boolean; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();
  const enforceOpenHours = options?.enforceOpenHours ?? isEnforceOpenHoursEnabled();

  const [cart] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, user.id))
    .limit(1);

  if (!cart || !cart.restaurantId) {
    return {
      restaurant: null,
      items: [],
      item_count: 0,
      total_rupees: 0,
      currency: "INR" as const,
      eta_minutes: null,
      profile_budget_rupees: user.defaultBudgetRupees,
      exceeds_profile_budget: false,
      requires_high_value_confirmation: false,
      delivery_address: user.addressText,
    };
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);

  const lines = await db
    .select({
      item: cartItems,
      dish: dishes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.userId, user.id));

  if (!restaurant || lines.length === 0) {
    return {
      restaurant: null,
      items: [],
      item_count: 0,
      total_rupees: 0,
      currency: "INR" as const,
      eta_minutes: null,
      profile_budget_rupees: user.defaultBudgetRupees,
      exceeds_profile_budget: false,
      requires_high_value_confirmation: false,
      delivery_address: user.addressText,
    };
  }

  const openEval = evaluateRestaurantOpen(
    { isOpen: restaurant.isOpen, openHours: restaurant.openHours },
    now,
    enforceOpenHours
  );

  const items = lines
    .sort((a, b) => a.dish.id.localeCompare(b.dish.id))
    .map(({ item, dish }) => ({
      dish_id: dish.id,
      name: dish.name,
      veg_type: dish.vegType,
      jain_friendly: dish.jainFriendly,
      spice_level: dish.spiceLevel,
      allergens: dish.allergens,
      unit_price: dish.priceRupees,
      quantity: item.quantity,
      line_total: dish.priceRupees * item.quantity,
      prep_minutes: dish.prepMinutes,
      rating: dish.rating,
    }));

  const totalRupees = items.reduce((sum, i) => sum + i.line_total, 0);
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
  const etaMinutes = computeEtaMinutes(
    maxPrep,
    restaurant.lat,
    restaurant.lng,
    user.lat,
    user.lng
  );

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      open_hours: restaurant.openHours,
      is_open: restaurant.isOpen,
      is_open_now: openEval.isOpenNow,
    },
    items,
    item_count: itemCount,
    total_rupees: totalRupees,
    currency: "INR" as const,
    eta_minutes: etaMinutes,
    profile_budget_rupees: user.defaultBudgetRupees,
    exceeds_profile_budget: totalRupees > user.defaultBudgetRupees,
    requires_high_value_confirmation: isHighValueOrder(totalRupees),
    delivery_address: user.addressText,
  };
}

export async function addToCart(
  tokenUser: AuthenticatedUser,
  params: {
    dish_id: string;
    quantity?: number;
    mode?: "add" | "set";
    replace_dish_id?: string;
    extra_allergens?: string[];
    max_budget?: number;
  },
  options?: { now?: Date; enforceOpenHours?: boolean; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();
  const enforceOpenHours = options?.enforceOpenHours ?? isEnforceOpenHoursEnabled();

  // Always reload current user profile from DB so mid-session edits take immediate effect.
  const user = await getUserById(tokenUser.id, db);
  const dishId = params.dish_id.trim().toUpperCase();
  const quantity = params.quantity ?? 1;
  const mode = params.mode ?? "add";

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new DomainError({
      code: "VALIDATION_ERROR",
      message: "Quantity must be an integer between 1 and 50.",
      safeNextStep: "Pass a valid integer quantity.",
    });
  }

  const [dish] = await db
    .select()
    .from(dishes)
    .where(eq(dishes.id, dishId))
    .limit(1);

  if (!dish) {
    throw new DomainError({
      code: "NOT_FOUND",
      message: `Dish "${params.dish_id}" was not found.`,
      safeNextStep: "Call get_menu with a restaurant ID to retrieve exact dish IDs (e.g. D0001).",
    });
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new DomainError({
      code: "NOT_FOUND",
      message: `Restaurant "${dish.restaurantId}" for dish "${dish.id}" was not found.`,
      safeNextStep: "Search for open restaurants and try again.",
    });
  }

  // Closed-restaurant check (is_open flag + ENFORCE_OPEN_HOURS IST window)
  const openEval = evaluateRestaurantOpen(
    { isOpen: restaurant.isOpen, openHours: restaurant.openHours },
    now,
    enforceOpenHours
  );
  if (!openEval.isOpenNow) {
    const reasonMsg =
      openEval.reason === "CLOSED_BY_FLAG"
        ? `"${restaurant.name}" (${restaurant.id}) is currently marked closed and cannot take orders.`
        : `"${restaurant.name}" (${restaurant.id}) is outside open hours (${restaurant.openHours} IST; now ${openEval.istTime} IST).`;
    throw new DomainError({
      code: "RESTAURANT_CLOSED",
      message: reasonMsg,
      safeNextStep: "Search for another restaurant that is currently open.",
      details: {
        restaurant_id: restaurant.id,
        open_hours: restaurant.openHours,
        ist_time: openEval.istTime,
        reason: openEval.reason,
      },
    });
  }

  // Guardrail check (diet + allergen, fail-closed)
  const check = checkDishAllowed(
    {
      id: dish.id,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: dish.allergens,
    },
    user.diet,
    user.allergens,
    params.extra_allergens ?? []
  );
  if (!check.allowed && check.error) {
    throw check.error;
  }

  await db.transaction(async (tx) => {
    const [existingCart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, user.id))
      .limit(1);

    const replaceId = params.replace_dish_id?.trim().toUpperCase();
    if (replaceId) {
      await tx
        .delete(cartItems)
        .where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, replaceId)));
    }

    const remainingItems = await tx
      .select({ item: cartItems, dish: dishes })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.userId, user.id));

    if (
      existingCart?.restaurantId &&
      existingCart.restaurantId !== restaurant.id &&
      remainingItems.length > 0
    ) {
      throw new DomainError({
        code: "MIXED_RESTAURANT_CART",
        message: `Your cart already has items from restaurant ${existingCart.restaurantId}. Cannot mix items from ${restaurant.id}.`,
        safeNextStep:
          "Clear/remove existing cart items first, or order from the current restaurant.",
        details: {
          current_restaurant_id: existingCart.restaurantId,
          requested_restaurant_id: restaurant.id,
        },
      });
    }

    if (!existingCart) {
      await tx.insert(carts).values({
        userId: user.id,
        restaurantId: restaurant.id,
        updatedAt: now,
      });
    } else {
      await tx
        .update(carts)
        .set({ restaurantId: restaurant.id, updatedAt: now })
        .where(eq(carts.userId, user.id));
    }

    const existingLine = remainingItems.find((r) => r.item.dishId === dish.id);
    const nextQty =
      existingLine && mode === "add" ? existingLine.item.quantity + quantity : quantity;

    if (nextQty > 50) {
      throw new DomainError({
        code: "VALIDATION_ERROR",
        message: "Quantity per dish cannot exceed 50.",
        safeNextStep: "Reduce the item quantity.",
      });
    }

    // Recompute projected cart total on server and enforce spoken max_budget if provided
    if (params.max_budget !== undefined) {
      const otherTotal = remainingItems
        .filter((r) => r.item.dishId !== dish.id)
        .reduce((sum, r) => sum + r.dish.priceRupees * r.item.quantity, 0);
      const projectedTotal = otherTotal + dish.priceRupees * nextQty;
      if (projectedTotal > params.max_budget) {
        throw new DomainError({
          code: "BUDGET_EXCEEDED",
          message: `Adding "${dish.name}" (${dish.id}) would bring the cart total to ₹${projectedTotal}, exceeding your stated limit of ₹${params.max_budget}.`,
          safeNextStep: `Choose a cheaper dish or reduce quantity to stay within ₹${params.max_budget}.`,
          details: { projected_total_rupees: projectedTotal, max_budget_rupees: params.max_budget },
        });
      }
    }

    if (existingLine) {
      await tx
        .update(cartItems)
        .set({ quantity: nextQty, updatedAt: now })
        .where(eq(cartItems.id, existingLine.item.id));
    } else {
      await tx.insert(cartItems).values({
        id: `ci_${randomUUID()}`,
        userId: user.id,
        dishId: dish.id,
        quantity: nextQty,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Any cart edit invalidates all pending confirmation IDs.
    await tx
      .update(orderConfirmations)
      .set({ invalidatedAt: now })
      .where(
        and(
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.invalidatedAt)
        )
      );
  });

  return viewCart(user, options);
}

export async function removeFromCart(
  user: AuthenticatedUser,
  dishIdRaw: string,
  options?: { now?: Date; enforceOpenHours?: boolean; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();
  const dishId = dishIdRaw.trim().toUpperCase();

  await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(cartItems)
      .where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId)))
      .returning();

    if (deleted.length === 0) {
      throw new DomainError({
        code: "NOT_FOUND",
        message: `Dish "${dishId}" is not in your cart.`,
        safeNextStep: "Call view_cart to inspect current cart items.",
      });
    }

    const remaining = await tx
      .select({ id: cartItems.id })
      .from(cartItems)
      .where(eq(cartItems.userId, user.id))
      .limit(1);

    if (remaining.length === 0) {
      await tx
        .update(carts)
        .set({ restaurantId: null, updatedAt: now })
        .where(eq(carts.userId, user.id));
    } else {
      await tx
        .update(carts)
        .set({ updatedAt: now })
        .where(eq(carts.userId, user.id));
    }

    await tx
      .update(orderConfirmations)
      .set({ invalidatedAt: now })
      .where(
        and(
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.invalidatedAt)
        )
      );
  });

  return viewCart(user, options);
}

export async function clearCart(
  user: AuthenticatedUser,
  db: AppDatabase = getDb()
): Promise<void> {
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
    await tx
      .update(carts)
      .set({ restaurantId: null, updatedAt: now })
      .where(eq(carts.userId, user.id));
    await tx
      .update(orderConfirmations)
      .set({ invalidatedAt: now })
      .where(
        and(
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.invalidatedAt)
        )
      );
  });
}
