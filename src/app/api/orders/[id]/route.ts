import { NextResponse } from "next/server";
import { trackOrder } from "@/domain/orders";
import { authenticateRequest, handleRouteError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await authenticateRequest(request);
    const { id } = await context.params;
    const order = await trackOrder(user, id);
    return NextResponse.json(order);
  } catch (err) {
    return handleRouteError(err);
  }
}
