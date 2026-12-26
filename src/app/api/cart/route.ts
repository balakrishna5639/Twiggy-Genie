import { NextResponse } from "next/server";
import { clearCart, viewCart } from "@/domain/cart";
import { authenticateRequest, handleRouteError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await authenticateRequest(request);
    const cart = await viewCart(user);
    return NextResponse.json(cart);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await authenticateRequest(request);
    await clearCart(user);
    const cart = await viewCart(user);
    return NextResponse.json(cart);
  } catch (err) {
    return handleRouteError(err);
  }
}
