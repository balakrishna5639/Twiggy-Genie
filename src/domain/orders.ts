import { randomBytes, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, isNull } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import {
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  orderEvents,
  orderItems,
  orders,
  restaurants,
} from "@/db/schema";
import { getUserById, type AuthenticatedUser } from "./auth";
import {
  CONFIRMATION_TTL_MINUTES,
  HIGH_VALUE_THRESHOLD_RUPEES,
  type OrderStatus,
} from "./constants";
import { DomainError } from "./errors";
import { computeEtaMinutes } from "./geo";
import {
  checkDishAllowed,
  computeCartHash,
  evaluateBudget,
  isHighValueOrder,
} from "./guardrails";
import {
  assertValidOrderTransition,
  deriveSimulatedStatus,
  getStatusNote,
  remainingEtaMinutes,
} from "./simulator";
import { evaluateRestaurantOpen, isEnforceOpenHoursEnabled } from "./time";

function generateConfirmationId(): string {
  return `cfm_${randomBytes(18).toString("base64url")}`;
}

export async function previewOrder(
  tokenUser: AuthenticatedUser,
  params?: { extra_allergens?: string[]; max_budget?: number },
  options?: { now?: Date; enforceOpenHours?: boolean; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();
  const enforceOpenHours = options?.enforceOpenHours ?? isEnforceOpenHoursEnabled();

  // Reload live profile so profile changes after add_to_cart are always enforced.
  const user = await getUserById(tokenUser.id, db);

  const [cart] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, user.id))
    .limit(1);

  if (!cart || !cart.restaurantId) {
    throw new DomainError({
      code: "EMPTY_CART",
      message: "Your cart is empty.",
      safeNextStep: "Add at least one compatible dish with add_to_cart before previewing.",
    });
  }

  const lines = await db
    .select({ item: cartItems, dish: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.userId, user.id));

  if (lines.length === 0) {
    throw new DomainError({
      code: "EMPTY_CART",
      message: "Your cart is empty.",
      safeNextStep: "Add at least one compatible dish with add_to_cart before previewing.",
    });
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new DomainError({
      code: "NOT_FOUND",
      message: `Restaurant "${cart.restaurantId}" was not found.`,
      safeNextStep: "Clear your cart and choose an open restaurant.",
    });
  }

  const openEval = evaluateRestaurantOpen(
    { isOpen: restaurant.isOpen, openHours: restaurant.openHours },
    now,
    enforceOpenHours
  );
  if (!openEval.isOpenNow) {
    throw new DomainError({
      code: "RESTAURANT_CLOSED",
      message:
        openEval.reason === "CLOSED_BY_FLAG"
          ? `"${restaurant.name}" (${restaurant.id}) is closed and cannot take orders.`
          : `"${restaurant.name}" (${restaurant.id}) is outside open hours (${restaurant.openHours} IST; now ${openEval.istTime} IST).`,
      safeNextStep: "Choose another open restaurant.",
    });
  }

  const extraAllergens = params?.extra_allergens ?? [];
  for (const { dish } of lines) {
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
      extraAllergens
    );
    if (!check.allowed && check.error) {
      throw check.error;
    }
  }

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
  const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
  const etaMinutes = computeEtaMinutes(
    maxPrep,
    restaurant.lat,
    restaurant.lng,
    user.lat,
    user.lng
  );

  const budgetEval = evaluateBudget(
    totalRupees,
    user.defaultBudgetRupees,
    params?.max_budget
  );

  const warnings: string[] = [];
  if (budgetEval.exceedsSpokenBudget) {
    warnings.push(
      `Total ₹${totalRupees} exceeds your stated limit of ₹${budgetEval.spokenMaxBudgetRupees}.`
    );
  }
  if (budgetEval.exceedsProfileBudget) {
    warnings.push(
      `Total ₹${totalRupees} exceeds your profile budget of ₹${user.defaultBudgetRupees}.`
    );
  }
  if (budgetEval.requiresHighValueConfirmation) {
    warnings.push(
      `Order total ₹${totalRupees} is above ₹${HIGH_VALUE_THRESHOLD_RUPEES} and requires a second explicit confirmation before placement.`
    );
  }

  const cartHash = computeCartHash({
    userId: user.id,
    restaurantId: restaurant.id,
    addressText: user.addressText,
    lat: user.lat,
    lng: user.lng,
    totalRupees,
    items: items.map((i) => ({
      dishId: i.dish_id,
      quantity: i.quantity,
      unitPriceRupees: i.unit_price,
    })),
  });

  const confirmationId = generateConfirmationId();
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MINUTES * 60_000);

  await db.transaction(async (tx) => {
    // Supersede any earlier unused confirmation for this user.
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

    await tx.insert(orderConfirmations).values({
      id: confirmationId,
      userId: user.id,
      restaurantId: restaurant.id,
      cartHash,
      addressText: user.addressText,
      lat: user.lat,
      lng: user.lng,
      totalRupees,
      etaMinutes,
      requiresHighValueConfirmation: budgetEval.requiresHighValueConfirmation,
      extraAllergens: [...new Set(extraAllergens.map((a) => a.trim().toLowerCase()))],
      spokenMaxBudgetRupees: budgetEval.spokenMaxBudgetRupees,
      expiresAt,
      createdAt: now,
    });
  });

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
    },
    items,
    total_rupees: totalRupees,
    currency: "INR" as const,
    eta_minutes: etaMinutes,
    delivery_address: user.addressText,
    profile_budget_rupees: user.defaultBudgetRupees,
    spoken_max_budget_rupees: budgetEval.spokenMaxBudgetRupees,
    exceeds_profile_budget: budgetEval.exceedsProfileBudget,
    exceeds_spoken_budget: budgetEval.exceedsSpokenBudget,
    requires_high_value_confirmation: budgetEval.requiresHighValueConfirmation,
    high_value_threshold_rupees: HIGH_VALUE_THRESHOLD_RUPEES,
    warnings,
  };
}

export async function placeOrder(
  tokenUser: AuthenticatedUser,
  params: {
    confirmation_id: string;
    confirm_high_value?: boolean;
    extra_allergens?: string[];
    max_budget?: number;
  },
  options?: {
    now?: Date;
    enforceOpenHours?: boolean;
    requireChatApproval?: boolean;
    db?: AppDatabase;
  }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();
  const enforceOpenHours = options?.enforceOpenHours ?? isEnforceOpenHoursEnabled();
  const confirmationId = params.confirmation_id.trim();

  if (!confirmationId) {
    throw new DomainError({
      code: "CONFIRMATION_INVALID",
      message: "A confirmation_id from preview_order is required.",
      safeNextStep: "Call preview_order first and obtain user confirmation.",
    });
  }

  return db.transaction(async (tx) => {
    // 1. Atomically claim the confirmation row so parallel calls can NEVER create two orders.
    const claimedRows = await tx
      .update(orderConfirmations)
      .set({ usedAt: now })
      .where(
        and(
          eq(orderConfirmations.id, confirmationId),
          eq(orderConfirmations.userId, tokenUser.id),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.invalidatedAt),
          gt(orderConfirmations.expiresAt, now)
        )
      )
      .returning();

    if (claimedRows.length === 0) {
      // Inspect scoped to userId so foreign confirmation IDs always return NOT_FOUND / invalid.
      const [existing] = await tx
        .select()
        .from(orderConfirmations)
        .where(
          and(
            eq(orderConfirmations.id, confirmationId),
            eq(orderConfirmations.userId, tokenUser.id)
          )
        )
        .limit(1);

      if (!existing) {
        throw new DomainError({
          code: "CONFIRMATION_INVALID",
          message: "Confirmation ID was not found for this user.",
          safeNextStep: "Call preview_order to generate a fresh confirmation ID.",
        });
      }
      if (existing.usedAt) {
        throw new DomainError({
          code: "CONFIRMATION_ALREADY_USED",
          message: "This confirmation ID has already been used.",
          safeNextStep: "Track your existing order or call preview_order for a new order.",
        });
      }
      if (existing.invalidatedAt) {
        throw new DomainError({
          code: "CONFIRMATION_STALE",
          message: "This confirmation ID was invalidated by a cart or profile change.",
          safeNextStep: "Call preview_order again and confirm the updated order.",
        });
      }
      throw new DomainError({
        code: "CONFIRMATION_EXPIRED",
        message: "This confirmation ID has expired (5-minute window).",
        safeNextStep: "Call preview_order to get a new confirmation ID.",
      });
    }

    const confirmation = claimedRows[0];

    // 2. Reload fresh user, cart, restaurant, and dishes inside the transaction.
    const user = await getUserById(tokenUser.id, tx as unknown as AppDatabase);

    const [cart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, user.id))
      .limit(1);

    if (!cart || !cart.restaurantId) {
      throw new DomainError({
        code: "EMPTY_CART",
        message: "Your cart is empty.",
        safeNextStep: "Add items and call preview_order again.",
      });
    }

    const lines = await tx
      .select({ item: cartItems, dish: dishes })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.userId, user.id));

    if (lines.length === 0) {
      throw new DomainError({
        code: "EMPTY_CART",
        message: "Your cart is empty.",
        safeNextStep: "Add items and call preview_order again.",
      });
    }

    const [restaurant] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId))
      .limit(1);

    if (!restaurant) {
      throw new DomainError({
        code: "NOT_FOUND",
        message: `Restaurant "${cart.restaurantId}" was not found.`,
        safeNextStep: "Choose another open restaurant.",
      });
    }

    // 3. Re-check restaurant open status.
    const openEval = evaluateRestaurantOpen(
      { isOpen: restaurant.isOpen, openHours: restaurant.openHours },
      now,
      enforceOpenHours
    );
    if (!openEval.isOpenNow) {
      throw new DomainError({
        code: "RESTAURANT_CLOSED",
        message:
          openEval.reason === "CLOSED_BY_FLAG"
            ? `"${restaurant.name}" (${restaurant.id}) is closed and cannot accept orders.`
            : `"${restaurant.name}" (${restaurant.id}) is outside open hours (${restaurant.openHours} IST; now ${openEval.istTime} IST).`,
        safeNextStep: "Choose another restaurant that is currently open.",
      });
    }

    // 4. Recompute total & verify unchanged cart/price/address hash.
    const totalRupees = lines.reduce(
      (sum, { item, dish }) => sum + dish.priceRupees * item.quantity,
      0
    );

    const currentHash = computeCartHash({
      userId: user.id,
      restaurantId: restaurant.id,
      addressText: user.addressText,
      lat: user.lat,
      lng: user.lng,
      totalRupees,
      items: lines.map(({ item, dish }) => ({
        dishId: dish.id,
        quantity: item.quantity,
        unitPriceRupees: dish.priceRupees,
      })),
    });

    if (
      currentHash !== confirmation.cartHash ||
      restaurant.id !== confirmation.restaurantId ||
      totalRupees !== confirmation.totalRupees
    ) {
      throw new DomainError({
        code: "CONFIRMATION_STALE",
        message: "Cart, prices, or delivery address changed since preview_order.",
        safeNextStep: "Call preview_order again to review and confirm the updated order.",
      });
    }

    // 5. Re-run every diet & allergen guardrail inside the placement transaction.
    const combinedExtraAllergens = [
      ...new Set([
        ...confirmation.extraAllergens,
        ...(params.extra_allergens ?? []),
      ]),
    ];
    for (const { dish } of lines) {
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
        combinedExtraAllergens
      );
      if (!check.allowed && check.error) {
        throw check.error;
      }
    }

    // 6. Enforce spoken budget ceiling if present.
    const effectiveSpokenBudget =
      confirmation.spokenMaxBudgetRupees !== null && params.max_budget !== undefined
        ? Math.min(confirmation.spokenMaxBudgetRupees, params.max_budget)
        : confirmation.spokenMaxBudgetRupees ?? params.max_budget ?? null;

    if (effectiveSpokenBudget !== null && totalRupees > effectiveSpokenBudget) {
      throw new DomainError({
        code: "BUDGET_EXCEEDED",
        message: `Order total ₹${totalRupees} exceeds your stated limit of ₹${effectiveSpokenBudget}.`,
        safeNextStep: `Reduce quantities or pick dishes totaling ₹${effectiveSpokenBudget} or less.`,
        details: { total_rupees: totalRupees, max_budget_rupees: effectiveSpokenBudget },
      });
    }

    // 7. Enforce ₹2,000 high-value second confirmation strictly above ₹2,000.
    if (isHighValueOrder(totalRupees) && !params.confirm_high_value) {
      throw new DomainError({
        code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
        message: `Order total ₹${totalRupees} is above ₹${HIGH_VALUE_THRESHOLD_RUPEES}. A second explicit confirmation (confirm_high_value: true) is required.`,
        safeNextStep:
          "Ask the user to explicitly confirm the high-value total above ₹2,000, then call place_order with confirm_high_value=true.",
        details: {
          total_rupees: totalRupees,
          threshold_rupees: HIGH_VALUE_THRESHOLD_RUPEES,
        },
      });
    }

    // 8. Optional Genie chat server-side approval check (enforced in code).
    if (options?.requireChatApproval) {
      if (!confirmation.approvedAt) {
        throw new DomainError({
          code: "APPROVAL_REQUIRED",
          message: "Order preview has not been explicitly approved by the user yet.",
          safeNextStep:
            "Show the preview (items, total, ETA, address) and wait for the user's explicit 'yes' or Confirm click.",
        });
      }
      if (isHighValueOrder(totalRupees) && !confirmation.approvedHighValueAt) {
        throw new DomainError({
          code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
          message: `Order total ₹${totalRupees} is above ₹${HIGH_VALUE_THRESHOLD_RUPEES} and requires a second explicit approval from the user.`,
          safeNextStep:
            "Ask the user to confirm this high-value order a second time before placing it.",
        });
      }
    }

    // 9. Create order, items, event log, and clear cart atomically.
    const orderId = `ord_${randomBytes(8).toString("hex")}`;
    const maxPrep = Math.max(...lines.map((l) => l.dish.prepMinutes));
    const etaMinutes = computeEtaMinutes(
      maxPrep,
      restaurant.lat,
      restaurant.lng,
      user.lat,
      user.lng
    );

    const [createdOrder] = await tx
      .insert(orders)
      .values({
        id: orderId,
        userId: user.id,
        restaurantId: restaurant.id,
        confirmationId: confirmation.id,
        status: "PLACED",
        totalRupees,
        etaMinutes,
        addressText: user.addressText,
        lat: user.lat,
        lng: user.lng,
        placedAt: now,
        statusUpdatedAt: now,
      })
      .returning();

    const sortedLines = [...lines].sort((a, b) => a.dish.id.localeCompare(b.dish.id));
    await tx.insert(orderItems).values(
      sortedLines.map(({ item, dish }) => ({
        id: `oi_${randomUUID()}`,
        orderId,
        dishId: dish.id,
        dishName: dish.name,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        allergens: dish.allergens,
        unitPriceRupees: dish.priceRupees,
        quantity: item.quantity,
        lineTotalRupees: dish.priceRupees * item.quantity,
      }))
    );

    await tx.insert(orderEvents).values({
      id: `oe_${randomUUID()}`,
      orderId,
      status: "PLACED",
      note: getStatusNote("PLACED"),
      occurredAt: now,
    });

    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
    await tx
      .update(carts)
      .set({ restaurantId: null, updatedAt: now })
      .where(eq(carts.userId, user.id));

    return {
      order_id: createdOrder.id,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      status: createdOrder.status,
      total_rupees: createdOrder.totalRupees,
      currency: "INR" as const,
      eta_minutes: createdOrder.etaMinutes,
      remaining_eta_minutes: remainingEtaMinutes(
        createdOrder.status,
        createdOrder.etaMinutes,
        createdOrder.placedAt,
        now
      ),
      delivery_address: createdOrder.addressText,
      placed_at: createdOrder.placedAt.toISOString(),
      status_updated_at: createdOrder.statusUpdatedAt.toISOString(),
      cancelled_at: null,
      delivered_at: null,
      items: sortedLines.map(({ item, dish }) => ({
        dish_id: dish.id,
        name: dish.name,
        veg_type: dish.vegType,
        jain_friendly: dish.jainFriendly,
        allergens: dish.allergens,
        unit_price: dish.priceRupees,
        quantity: item.quantity,
        line_total: dish.priceRupees * item.quantity,
      })),
      events: [
        {
          status: "PLACED" as const,
          note: getStatusNote("PLACED"),
          occurred_at: now.toISOString(),
        },
      ],
    };
  });
}

async function syncOrderSimulation(
  orderRow: typeof orders.$inferSelect,
  now: Date,
  db: AppDatabase
): Promise<typeof orders.$inferSelect> {
  const { targetStatus, intermediateStatuses } = deriveSimulatedStatus(
    orderRow.status,
    orderRow.placedAt,
    now
  );
  if (intermediateStatuses.length === 0) return orderRow;

  await db.transaction(async (tx) => {
    const [fresh] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderRow.id))
      .limit(1);
    if (!fresh || fresh.status === "CANCELLED" || fresh.status === "DELIVERED") {
      return;
    }
    const recomputed = deriveSimulatedStatus(fresh.status, fresh.placedAt, now);
    if (recomputed.intermediateStatuses.length === 0) return;

    for (const nextStatus of recomputed.intermediateStatuses) {
      assertValidOrderTransition(fresh.status, nextStatus);
      await tx.insert(orderEvents).values({
        id: `oe_${randomUUID()}`,
        orderId: fresh.id,
        status: nextStatus,
        note: getStatusNote(nextStatus),
        occurredAt: now,
      });
      fresh.status = nextStatus;
    }

    await tx
      .update(orders)
      .set({
        status: recomputed.targetStatus,
        statusUpdatedAt: now,
        ...(recomputed.targetStatus === "DELIVERED" ? { deliveredAt: now } : {}),
      })
      .where(eq(orders.id, fresh.id));
  });

  const [updated] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderRow.id))
    .limit(1);
  return updated ?? { ...orderRow, status: targetStatus };
}

async function hydrateOrder(
  orderRow: typeof orders.$inferSelect,
  now: Date,
  db: AppDatabase
) {
  const synced = await syncOrderSimulation(orderRow, now, db);
  const [restaurant] = await db
    .select({ name: restaurants.name })
    .from(restaurants)
    .where(eq(restaurants.id, synced.restaurantId))
    .limit(1);
  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, synced.id))
    .orderBy(asc(orderItems.dishId));
  const events = await db
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.orderId, synced.id))
    .orderBy(asc(orderEvents.occurredAt));

  return {
    order_id: synced.id,
    restaurant_id: synced.restaurantId,
    restaurant_name: restaurant?.name ?? synced.restaurantId,
    status: synced.status,
    total_rupees: synced.totalRupees,
    currency: "INR" as const,
    eta_minutes: synced.etaMinutes,
    remaining_eta_minutes: remainingEtaMinutes(
      synced.status,
      synced.etaMinutes,
      synced.placedAt,
      now
    ),
    delivery_address: synced.addressText,
    placed_at: synced.placedAt.toISOString(),
    status_updated_at: synced.statusUpdatedAt.toISOString(),
    cancelled_at: synced.cancelledAt ? synced.cancelledAt.toISOString() : null,
    delivered_at: synced.deliveredAt ? synced.deliveredAt.toISOString() : null,
    items: items.map((i) => ({
      dish_id: i.dishId,
      name: i.dishName,
      veg_type: i.vegType,
      jain_friendly: i.jainFriendly,
      allergens: i.allergens,
      unit_price: i.unitPriceRupees,
      quantity: i.quantity,
      line_total: i.lineTotalRupees,
    })),
    events: events.map((e) => ({
      status: e.status,
      note: e.note,
      occurred_at: e.occurredAt.toISOString(),
    })),
  };
}

export async function trackOrder(
  user: AuthenticatedUser,
  orderId: string,
  options?: { now?: Date; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();

  const [orderRow] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId.trim()), eq(orders.userId, user.id)))
    .limit(1);

  if (!orderRow) {
    throw new DomainError({
      code: "NOT_FOUND",
      message: "Order not found.",
      safeNextStep: "Verify the order ID belongs to your account.",
    });
  }

  return hydrateOrder(orderRow, now, db);
}

export async function listUserOrders(
  user: AuthenticatedUser,
  options?: { now?: Date; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(20);

  return Promise.all(rows.map((r) => hydrateOrder(r, now, db)));
}

export async function cancelOrder(
  user: AuthenticatedUser,
  orderId: string,
  options?: { now?: Date; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();

  const [existing] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId.trim()), eq(orders.userId, user.id)))
    .limit(1);

  if (!existing) {
    throw new DomainError({
      code: "NOT_FOUND",
      message: "Order not found.",
      safeNextStep: "Verify the order ID belongs to your account.",
    });
  }

  const synced = await syncOrderSimulation(existing, now, db);
  assertValidOrderTransition(synced.status, "CANCELLED");

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(orders)
      .set({
        status: "CANCELLED",
        cancelledAt: now,
        statusUpdatedAt: now,
      })
      .where(and(eq(orders.id, synced.id), eq(orders.userId, user.id)))
      .returning();

    if (updated) {
      await tx.insert(orderEvents).values({
        id: `oe_${randomUUID()}`,
        orderId: synced.id,
        status: "CANCELLED",
        note: getStatusNote("CANCELLED"),
        occurredAt: now,
      });
    }
  });

  return trackOrder(user, synced.id, { now, db });
}

/**
 * Advances an order status by exactly one step via the simulator validator.
 * Rejects skips and reversals.
 */
export async function advanceOrderStatus(
  user: AuthenticatedUser,
  orderId: string,
  nextStatus: OrderStatus,
  options?: { now?: Date; db?: AppDatabase }
) {
  const db = options?.db ?? getDb();
  const now = options?.now ?? new Date();

  const [existing] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId.trim()), eq(orders.userId, user.id)))
    .limit(1);

  if (!existing) {
    throw new DomainError({
      code: "NOT_FOUND",
      message: "Order not found.",
      safeNextStep: "Verify the order ID belongs to your account.",
    });
  }

  assertValidOrderTransition(existing.status, nextStatus);

  await db.transaction(async (tx) => {
    await tx
      .update(orders)
      .set({
        status: nextStatus,
        statusUpdatedAt: now,
        ...(nextStatus === "DELIVERED" ? { deliveredAt: now } : {}),
        ...(nextStatus === "CANCELLED" ? { cancelledAt: now } : {}),
      })
      .where(and(eq(orders.id, existing.id), eq(orders.userId, user.id)));

    await tx.insert(orderEvents).values({
      id: `oe_${randomUUID()}`,
      orderId: existing.id,
      status: nextStatus,
      note: getStatusNote(nextStatus),
      occurredAt: now,
    });
  });

  return trackOrder(user, existing.id, { now, db });
}

/** Marks the user's latest active preview confirmation as approved by a subsequent chat message. */
export async function markLatestConfirmationApproved(
  userId: string,
  db: AppDatabase = getDb()
): Promise<{
  confirmationId: string;
  requiresHighValueConfirmation: boolean;
  approvedFirst: boolean;
  approvedHighValue: boolean;
} | null> {
  const now = new Date();
  const [latest] = await db
    .select()
    .from(orderConfirmations)
    .where(
      and(
        eq(orderConfirmations.userId, userId),
        isNull(orderConfirmations.usedAt),
        isNull(orderConfirmations.invalidatedAt),
        gt(orderConfirmations.expiresAt, now)
      )
    )
    .orderBy(desc(orderConfirmations.createdAt))
    .limit(1);

  if (!latest) return null;

  if (!latest.approvedAt) {
    await db
      .update(orderConfirmations)
      .set({ approvedAt: now })
      .where(eq(orderConfirmations.id, latest.id));
    return {
      confirmationId: latest.id,
      requiresHighValueConfirmation: latest.requiresHighValueConfirmation,
      approvedFirst: true,
      approvedHighValue: false,
    };
  }

  if (latest.requiresHighValueConfirmation && !latest.approvedHighValueAt) {
    await db
      .update(orderConfirmations)
      .set({ approvedHighValueAt: now })
      .where(eq(orderConfirmations.id, latest.id));
    return {
      confirmationId: latest.id,
      requiresHighValueConfirmation: true,
      approvedFirst: true,
      approvedHighValue: true,
    };
  }

  return {
    confirmationId: latest.id,
    requiresHighValueConfirmation: latest.requiresHighValueConfirmation,
    approvedFirst: true,
    approvedHighValue: Boolean(latest.approvedHighValueAt),
  };
}

export async function getActiveConfirmationForUser(
  userId: string,
  db: AppDatabase = getDb()
) {
  const now = new Date();
  const [latest] = await db
    .select()
    .from(orderConfirmations)
    .where(
      and(
        eq(orderConfirmations.userId, userId),
        isNull(orderConfirmations.usedAt),
        isNull(orderConfirmations.invalidatedAt),
        gt(orderConfirmations.expiresAt, now)
      )
    )
    .orderBy(desc(orderConfirmations.createdAt))
    .limit(1);
  return latest ?? null;
}
