import { NextResponse } from "next/server";
import { addToCart } from "@/domain/cart";
import { AddToCartInputSchema } from "@/domain/schemas";
import { authenticateRequest, handleRouteError, parseJsonBody } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user } = await authenticateRequest(request);
    const body = await parseJsonBody(request, AddToCartInputSchema);
    const cart = await addToCart(user, body);
    return NextResponse.json(cart);
  } catch (err) {
    return handleRouteError(err);
  }
}
