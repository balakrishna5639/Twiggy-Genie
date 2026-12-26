import { NextResponse } from "next/server";
import { searchRestaurants } from "@/domain/catalog";
import { SearchRestaurantsInputSchema } from "@/domain/schemas";
import { authenticateRequest, handleRouteError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseOptionalInt(val: string | null): number | undefined {
  if (val === null || val === "") return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : NaN;
}

function parseOptionalNumber(val: string | null): number | undefined {
  if (val === null || val === "") return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : NaN;
}

function parseOptionalBool(val: string | null): boolean | undefined {
  if (val === null || val === "") return undefined;
  if (val === "true" || val === "1") return true;
  if (val === "false" || val === "0") return false;
  return undefined;
}

export async function GET(request: Request) {
  try {
    const { user } = await authenticateRequest(request);
    const url = new URL(request.url);
    const sp = url.searchParams;
    const rawAllergens = sp.get("extra_allergens");

    const parsed = SearchRestaurantsInputSchema.parse({
      query: sp.get("query") || undefined,
      city: sp.get("city") || undefined,
      cuisine: sp.get("cuisine") || undefined,
      veg_only: parseOptionalBool(sp.get("veg_only")),
      max_price: parseOptionalInt(sp.get("max_price")),
      max_spice: parseOptionalInt(sp.get("max_spice")),
      min_spice: parseOptionalInt(sp.get("min_spice")),
      min_rating: parseOptionalNumber(sp.get("min_rating")),
      max_eta_minutes: parseOptionalInt(sp.get("max_eta_minutes")),
      open_only: parseOptionalBool(sp.get("open_only")) ?? true,
      extra_allergens: rawAllergens
        ? rawAllergens.split(",").map((a) => a.trim()).filter(Boolean)
        : undefined,
      limit: parseOptionalInt(sp.get("limit")) ?? 10,
      offset: parseOptionalInt(sp.get("offset")) ?? 0,
    });

    const result = await searchRestaurants(user, parsed);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
