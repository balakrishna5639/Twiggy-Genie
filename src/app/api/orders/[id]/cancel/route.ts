import { NextResponse } from "next/server";
import { cancelOrder } from "@/domain/orders";
import { authenticateRequest, handleRouteError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await authenticateRequest(request);
    const { id } = await context.params;
    const order = await cancelOrder(user, id);
    return NextResponse.json(order);
  } catch (err) {
    return handleRouteError(err);
  }
}
