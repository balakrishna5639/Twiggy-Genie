import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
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

/**
 * Returns the authenticated user's cart grouped by restaurant.
 * Multi-restaurant carts are allowed: each restaurant's items are delivered separately
 * with its own ETA, open-hours status, and subtotal.
 */
export async function viewCart(
  user: AuthenticatedUser,
  options?: { now?: Date; enforceOpenHours?: boolean; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();
  const enforceOpenHours = options?.enforceOpenHours ?? isEnforceOpenHoursEnabled();

  const lines = await db
    .select({
      item: cartItems,
      dish: dishes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.userId, user.id));

  if (lines.length === 0) {
    return {
      restaurant: null,
      restaurants: [],
      delivered_separately: false,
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

  const rIds = [...new Set(lines.map((l) => l.dish.restaurantId))];
  const rRows = await db
    .select()
    .from(restaurants)
    .where(inArray(restaurants.id, rIds));
  const rMap = new Map(rRows.map((r) => [r.id, r]));

  const sortedLines = [...lines].sort((a, b) =>
    a.dish.restaurantId === b.dish.restaurantId
      ? a.dish.id.localeCompare(b.dish.id)
      : a.dish.restaurantId.localeCompare(b.dish.restaurantId)
  );

  const items = sortedLines.map(({ item, dish }) => {
    const r = rMap.get(dish.restaurantId);
    return {
      dish_id: dish.id,
      restaurant_id: dish.restaurantId,
      restaurant_name: r?.name ?? dish.restaurantId,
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
    };
  });

  const grouped = new Map<string, typeof items>();
  for (const line of items) {
    const arr = grouped.get(line.restaurant_id) ?? [];
    arr.push(line);
    grouped.set(line.restaurant_id, arr);
  }

  const restaurantGroups = [...grouped.entries()]
    .map(([rId, groupItems]) => {
      const r = rMap.get(rId);
      if (!r) return null;
      const openEval = evaluateRestaurantOpen(
        { isOpen: r.isOpen, openHours: r.openHours },
        now,
        enforceOpenHours
      );
      const maxPrep = Math.max(...groupItems.map((i) => i.prep_minutes));
      const etaMinutes = computeEtaMinutes(maxPrep, r.lat, r.lng, user.lat, user.lng);
      const subtotalRupees = groupItems.reduce((sum, i) => sum + i.line_total, 0);
      return {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        open_hours: r.openHours,
        is_open: r.isOpen,
        is_open_now: openEval.isOpenNow,
        eta_minutes: etaMinutes,
        subtotal_rupees: subtotalRupees,
        items: groupItems,
      };
    })
    .filter((g): g is NonNullable<typeof g> => g !== null);

  const primary = restaurantGroups[0] ?? null;
  const totalRupees = items.reduce((sum, i) => sum + i.line_total, 0);
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const overallEta =
    restaurantGroups.length > 0
      ? Math.max(...restaurantGroups.map((g) => g.eta_minutes))
      : null;

  return {
    restaurant: primary
      ? {
          id: primary.id,
          name: primary.name,
          city: primary.city,
          cuisine: primary.cuisine,
          open_hours: primary.open_hours,
          is_open: primary.is_open,
          is_open_now: primary.is_open_now,
        }
      : null,
    restaurants: restaurantGroups,
    delivered_separately: restaurantGroups.length > 1,
    items,
    item_count: itemCount,
    total_rupees: totalRupees,
    currency: "INR" as const,
    eta_minutes: overallEta,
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

    if (!existingCart) {
      await tx.insert(carts).values({
        userId: user.id,
        restaurantId: restaurant.id,
        updatedAt: now,
      });
    } else {
      await tx
        .update(carts)
        .set({
          restaurantId: existingCart.restaurantId ?? restaurant.id,
          updatedAt: now,
        })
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
      .select({ restaurantId: dishes.restaurantId })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.userId, user.id))
      .limit(1);

    await tx
      .update(carts)
      .set({ restaurantId: remaining[0]?.restaurantId ?? null, updatedAt: now })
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
