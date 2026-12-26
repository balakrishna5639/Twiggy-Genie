import { NextResponse } from "next/server";
import { listUserOrders, placeOrder } from "@/domain/orders";
import { PlaceOrderInputSchema } from "@/domain/schemas";
import { authenticateRequest, handleRouteError, parseJsonBody } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await authenticateRequest(request);
    const orders = await listUserOrders(user);
    return NextResponse.json({ orders });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await authenticateRequest(request);
    const body = await parseJsonBody(request, PlaceOrderInputSchema);
    const order = await placeOrder(user, body);
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
