import { NextResponse } from "next/server";
import { removeFromCart } from "@/domain/cart";
import { authenticateRequest, handleRouteError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ dishId: string }> }
) {
  try {
    const { user } = await authenticateRequest(request);
    const { dishId } = await context.params;
    const cart = await removeFromCart(user, dishId);
    return NextResponse.json(cart);
  } catch (err) {
    return handleRouteError(err);
  }
}
