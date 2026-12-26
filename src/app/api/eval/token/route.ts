import { NextResponse } from "next/server";
import { createEvalUserAndToken } from "@/domain/auth";
import { EvalTokenInputSchema } from "@/domain/schemas";
import { handleRouteError, parseJsonBody } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request, EvalTokenInputSchema);
    const { token } = await createEvalUserAndToken({
      diet: body.diet,
      allergens: body.allergens,
      city: body.city,
      budget: body.budget,
    });
    return NextResponse.json({ token }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
