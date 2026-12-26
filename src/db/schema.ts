import {
  pgTable,
  pgEnum,
  text,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const dietEnum = pgEnum("diet_type", [
  "veg",
  "jain",
  "eggetarian",
  "nonveg",
]);

export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);

export const orderStatusEnum = pgEnum("order_status", [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

export const tokenKindEnum = pgEnum("token_kind", ["session", "bearer"]);

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    name: text("name").notNull(),
    diet: dietEnum("diet").notNull().default("veg"),
    allergens: text("allergens").array().notNull().default([]),
    defaultBudgetRupees: integer("default_budget_rupees").notNull().default(500),
    city: text("city").notNull().default("Bengaluru"),
    addressText: text("address_text").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    isEvalUser: boolean("is_eval_user").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("users_city_idx").on(table.city)]
);

export const authTokens = pgTable(
  "auth_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    kind: tokenKindEnum("kind").notNull().default("bearer"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("auth_tokens_user_idx").on(table.userId),
    uniqueIndex("auth_tokens_hash_idx").on(table.tokenHash),
  ]
);

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(), // R001..R120
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    timezone: text("timezone").notNull().default("Asia/Kolkata"),
    isOpen: boolean("is_open").notNull().default(true),
    priceBand: integer("price_band").notNull(),
  },
  (table) => [
    index("restaurants_city_cuisine_open_idx").on(
      table.city,
      table.cuisine,
      table.isOpen
    ),
  ]
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(), // D0001..D3000
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: vegTypeEnum("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull().default(false),
    spiceLevel: integer("spice_level").notNull().default(0),
    allergens: text("allergens").array().notNull().default([]),
    priceRupees: integer("price_rupees").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (table) => [
    index("dishes_restaurant_idx").on(table.restaurantId),
    index("dishes_filter_idx").on(
      table.restaurantId,
      table.vegType,
      table.jainFriendly,
      table.priceRupees
    ),
  ]
);

export const carts = pgTable("carts", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => carts.userId, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("cart_items_user_dish_idx").on(table.userId, table.dishId),
    index("cart_items_user_idx").on(table.userId),
  ]
);

export const orderConfirmations = pgTable(
  "order_confirmations",
  {
    id: text("id").primaryKey(), // Random confirmation id returned by preview_order
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    cartHash: text("cart_hash").notNull(),
    addressText: text("address_text").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    totalRupees: integer("total_rupees").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    requiresHighValueConfirmation: boolean("requires_high_value_confirmation")
      .notNull()
      .default(false),
    extraAllergens: text("extra_allergens").array().notNull().default([]),
    spokenMaxBudgetRupees: integer("spoken_max_budget_rupees"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
    /** Server-side approval tracking for Genie chat (enforced in code). */
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedHighValueAt: timestamp("approved_high_value_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("order_confirmations_user_idx").on(table.userId)]
);

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    confirmationId: text("confirmation_id")
      .notNull()
      .unique()
      .references(() => orderConfirmations.id),
    status: orderStatusEnum("status").notNull().default("PLACED"),
    totalRupees: integer("total_rupees").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    addressText: text("address_text").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    statusUpdatedAt: timestamp("status_updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (table) => [
    index("orders_user_placed_idx").on(table.userId, table.placedAt),
    index("orders_status_idx").on(table.status),
  ]
);

export const orderItems = pgTable(
  "order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    dishName: text("dish_name").notNull(),
    vegType: vegTypeEnum("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    allergens: text("allergens").array().notNull().default([]),
    unitPriceRupees: integer("unit_price_rupees").notNull(),
    quantity: integer("quantity").notNull(),
    lineTotalRupees: integer("line_total_rupees").notNull(),
  },
  (table) => [index("order_items_order_idx").on(table.orderId)]
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: orderStatusEnum("status").notNull(),
    note: text("note").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("order_events_order_idx").on(table.orderId, table.occurredAt)]
);
