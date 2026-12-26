import { NextResponse } from "next/server";
import { getMenu } from "@/domain/catalog";
import { GetMenuInputSchema } from "@/domain/schemas";
import { authenticateRequest, handleRouteError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseOptionalInt(val: string | null): number | undefined {
  if (val === null || val === "") return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : NaN;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await authenticateRequest(request);
    const { id } = await context.params;
    const sp = new URL(request.url).searchParams;
    const rawAllergens = sp.get("extra_allergens");

    const parsed = GetMenuInputSchema.parse({
      restaurant_id: id,
      query: sp.get("query") || undefined,
      max_price: parseOptionalInt(sp.get("max_price")),
      max_spice: parseOptionalInt(sp.get("max_spice")),
      min_spice: parseOptionalInt(sp.get("min_spice")),
      max_eta_minutes: parseOptionalInt(sp.get("max_eta_minutes")),
      compatible_only: sp.get("compatible_only") === "true",
      extra_allergens: rawAllergens
        ? rawAllergens.split(",").map((a) => a.trim()).filter(Boolean)
        : undefined,
    });

    const result = await getMenu(user, parsed);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
