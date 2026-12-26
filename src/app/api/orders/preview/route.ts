import { NextResponse } from "next/server";
import { previewOrder } from "@/domain/orders";
import { PreviewOrderInputSchema } from "@/domain/schemas";
import { authenticateRequest, handleRouteError, parseJsonBody } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { user } = await authenticateRequest(request);
    const rawText = await request.text();
    const body = rawText.trim()
      ? PreviewOrderInputSchema.parse(JSON.parse(rawText))
      : {};
    const preview = await previewOrder(user, body);
    return NextResponse.json(preview);
  } catch (err) {
    return handleRouteError(err);
  }
}
