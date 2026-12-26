import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import { authTokens, users } from "@/db/schema";
import {
  createEvalUserAndToken,
  hashToken,
  resolveUserFromToken,
  updateUserProfile,
} from "@/domain/auth";
import { addToCart, viewCart } from "@/domain/cart";
import { getMenu, searchRestaurants } from "@/domain/catalog";
import {
  advanceOrderStatus,
  cancelOrder,
  placeOrder,
  previewOrder,
  trackOrder,
} from "@/domain/orders";

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("Neon Postgres integration & order safety", () => {
  const createdUserIds: string[] = [];
  // 14:00 IST = 08:30 UTC (inside 10:00-23:00 open hours)
  const openTime = new Date("2026-12-26T08:30:00Z");

  afterAll(async () => {
    const db = getDb();
    for (const uid of createdUserIds) {
      await db.delete(users).where(eq(users.id, uid));
    }
    await closeDb();
  });

  async function makeUser(profile: {
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens: string[];
    city: string;
    budget?: number;
  }) {
    const res = await createEvalUserAndToken(profile);
    createdUserIds.push(res.user.id);
    return res;
  }

  it("stores SHA-256 token hash only and resolves the scoped user", async () => {
    const { token, user } = await makeUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    const db = getDb();
    const [row] = await db
      .select()
      .from(authTokens)
      .where(eq(authTokens.tokenHash, hashToken(token)))
      .limit(1);
    expect(row).toBeDefined();
    expect(row.tokenHash).not.toBe(token);

    const resolved = await resolveUserFromToken(token);
    expect(resolved?.id).toBe(user.id);
  });

  it("enforces closed restaurant rule on add_to_cart (R013 has is_open=false)", async () => {
    const { user } = await makeUser({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const menu = await getMenu(user, { restaurant_id: "R013" }, { now: openTime });
    expect(menu.restaurant.is_open).toBe(false);
    expect(menu.restaurant.is_open_now).toBe(false);

    await expect(
      addToCart(
        user,
        { dish_id: menu.dishes[0].id, quantity: 1 },
        { now: openTime, enforceOpenHours: false }
      )
    ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
  });

  it("catches profile allergen changes after adding to cart", async () => {
    const { user } = await makeUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    const search = await searchRestaurants(user, { city: "Bengaluru" }, { now: openTime });
    const r001Menu = await getMenu(user, { restaurant_id: "R001" }, { now: openTime });
    const upma = r001Menu.dishes.find((d) => d.allergens.includes("tree_nut"));
    expect(search.restaurants.length).toBeGreaterThan(0);
    expect(upma).toBeDefined();

    await addToCart(user, { dish_id: upma!.id, quantity: 1 }, { now: openTime });
    const preview = await previewOrder(user, {}, { now: openTime });

    // Change profile to block "nuts" (must block tree_nut AND invalidate preview)
    await updateUserProfile(user.id, { allergens: ["nuts"] });
    await expect(previewOrder(user, {}, { now: openTime })).rejects.toMatchObject({
      code: "ALLERGEN_CONFLICT",
    });
    await expect(
      placeOrder(user, { confirmation_id: preview.confirmation_id }, { now: openTime })
    ).rejects.toMatchObject({ code: "CONFIRMATION_STALE" });
  });

  it("enforces expired, reused, foreign, and stale confirmation IDs + concurrent single order", async () => {
    const { user: userA } = await makeUser({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
    const { user: userB } = await makeUser({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });

    await addToCart(userA, { dish_id: "D0001", quantity: 1 }, { now: openTime });
    const preview = await previewOrder(userA, {}, { now: openTime });

    // Foreign user cannot use userA's confirmation_id
    await expect(
      placeOrder(userB, { confirmation_id: preview.confirmation_id }, { now: openTime })
    ).rejects.toMatchObject({ code: "CONFIRMATION_INVALID" });

    // Expired confirmation rejected (6 minutes later)
    const expiredAt = new Date(openTime.getTime() + 6 * 60_000);
    await expect(
      placeOrder(userA, { confirmation_id: preview.confirmation_id }, { now: expiredAt })
    ).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });

    // Cart edit invalidates previous confirmation
    await addToCart(userA, { dish_id: "D0001", quantity: 2, mode: "set" }, { now: openTime });
    await expect(
      placeOrder(userA, { confirmation_id: preview.confirmation_id }, { now: openTime })
    ).rejects.toMatchObject({ code: "CONFIRMATION_STALE" });

    // Fresh preview + two parallel place_order calls -> EXACTLY 1 order succeeds
    const freshPreview = await previewOrder(userA, {}, { now: openTime });
    const results = await Promise.allSettled([
      placeOrder(userA, { confirmation_id: freshPreview.confirmation_id }, { now: openTime }),
      placeOrder(userA, { confirmation_id: freshPreview.confirmation_id }, { now: openTime }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const order = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof placeOrder>>>).value;

    // Cross-user isolation: userB gets NOT_FOUND on userA's order
    await expect(trackOrder(userB, order.order_id, { now: openTime })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    // Cart is cleared
    const cartAfter = await viewCart(userA, { now: openTime });
    expect(cartAfter.items).toHaveLength(0);

    // Illegal transition rejected
    await expect(
      advanceOrderStatus(userA, order.order_id, "DELIVERED", { now: openTime })
    ).rejects.toMatchObject({ code: "INVALID_STATUS_TRANSITION" });

    // Legal single-step advances then cancel blocked in PREPARING
    await advanceOrderStatus(userA, order.order_id, "ACCEPTED", { now: openTime });
    await advanceOrderStatus(userA, order.order_id, "PREPARING", { now: openTime });
    await expect(cancelOrder(userA, order.order_id, { now: openTime })).rejects.toMatchObject({
      code: "CANCEL_NOT_ALLOWED",
    });
  });

  it("enforces second explicit confirmation strictly above ₹2,000", async () => {
    const { user } = await makeUser({ diet: "veg", allergens: [], city: "Bengaluru", budget: 5000 });
    // D0001 = ₹343; qty 6 = ₹2,058 (> 2000)
    await addToCart(user, { dish_id: "D0001", quantity: 6 }, { now: openTime });
    const preview = await previewOrder(user, {}, { now: openTime });
    expect(preview.total_rupees).toBe(2058);
    expect(preview.requires_high_value_confirmation).toBe(true);

    await expect(
      placeOrder(
        user,
        { confirmation_id: preview.confirmation_id, confirm_high_value: false },
        { now: openTime }
      )
    ).rejects.toMatchObject({ code: "HIGH_VALUE_CONFIRMATION_REQUIRED" });

    // Fresh preview after failed claim, then succeed with confirm_high_value=true
    const preview2 = await previewOrder(user, {}, { now: openTime });
    const placed = await placeOrder(
      user,
      { confirmation_id: preview2.confirmation_id, confirm_high_value: true },
      { now: openTime }
    );
    expect(placed.status).toBe("PLACED");
    expect(placed.total_rupees).toBe(2058);
  });

  it("supports multi-restaurant carts and places separate orders delivered separately", async () => {
    const { user } = await makeUser({ diet: "veg", allergens: [], city: "Bengaluru", budget: 2000 });
    const r001Menu = await getMenu(user, { restaurant_id: "R001", compatible_only: true }, { now: openTime });
    const r007Menu = await getMenu(user, { restaurant_id: "R007", compatible_only: true }, { now: openTime });

    await addToCart(user, { dish_id: r001Menu.dishes[0].id, quantity: 1 }, { now: openTime });
    const cart = await addToCart(user, { dish_id: r007Menu.dishes[0].id, quantity: 1 }, { now: openTime });

    expect(cart.delivered_separately).toBe(true);
    expect(cart.restaurants).toHaveLength(2);
    expect(cart.items).toHaveLength(2);

    const preview = await previewOrder(user, {}, { now: openTime });
    expect(preview.delivered_separately).toBe(true);
    expect(preview.restaurants).toHaveLength(2);

    const placed = await placeOrder(user, { confirmation_id: preview.confirmation_id }, { now: openTime });
    expect(placed.delivered_separately).toBe(true);
    expect(placed.related_order_ids).toHaveLength(2);

    const cartAfter = await viewCart(user, { now: openTime });
    expect(cartAfter.items).toHaveLength(0);
  });
});
