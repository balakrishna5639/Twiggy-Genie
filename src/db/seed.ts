import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { closeDb, getDb } from "./index";
import { dishes, restaurants } from "./schema";
import { TIMEZONE_IST, type VegType } from "@/domain/constants";
import { normalizeAllergens } from "@/domain/allergens";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

async function seed() {
  const db = getDb();
  const dataDir = path.resolve(process.cwd(), "data");
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8")
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8")
  ) as RawDish[];

  console.log(
    `Seeding ${rawRestaurants.length} restaurants and ${rawDishes.length} dishes (integer rupees)...`
  );

  await db
    .insert(restaurants)
    .values(
      rawRestaurants.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        timezone: TIMEZONE_IST,
        isOpen: r.is_open,
        priceBand: r.price_band,
      }))
    )
    .onConflictDoUpdate({
      target: restaurants.id,
      set: {
        name: sql`excluded.name`,
        city: sql`excluded.city`,
        cuisine: sql`excluded.cuisine`,
        description: sql`excluded.description`,
        lat: sql`excluded.lat`,
        lng: sql`excluded.lng`,
        rating: sql`excluded.rating`,
        openHours: sql`excluded.open_hours`,
        timezone: sql`excluded.timezone`,
        isOpen: sql`excluded.is_open`,
        priceBand: sql`excluded.price_band`,
      },
    });

  // Insert dishes in chunks to stay well under Postgres parameter limits.
  const CHUNK_SIZE = 250;
  for (let i = 0; i < rawDishes.length; i += CHUNK_SIZE) {
    const chunk = rawDishes.slice(i, i + CHUNK_SIZE);
    await db
      .insert(dishes)
      .values(
        chunk.map((d) => {
          if (!Number.isInteger(d.price) || d.price < 0) {
            throw new Error(`Invalid integer rupee price on dish ${d.id}: ${d.price}`);
          }
          const normalized = normalizeAllergens(d.allergens);
          if (normalized.unknown.length > 0) {
            throw new Error(
              `Unknown allergen token(s) on dish ${d.id}: ${normalized.unknown.join(", ")}`
            );
          }
          return {
            id: d.id,
            restaurantId: d.restaurant_id,
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergens: normalized.canonical,
            priceRupees: d.price, // Integer rupees, no paise conversion
            prepMinutes: d.prep_minutes,
            rating: d.rating,
          };
        })
      )
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          priceRupees: sql`excluded.price_rupees`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
  }

  const [{ count: rCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(restaurants);
  const [{ count: dCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(dishes);

  console.log(`Seed complete: ${rCount} restaurants, ${dCount} dishes.`);
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
