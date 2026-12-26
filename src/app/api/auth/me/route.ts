import { NextResponse } from "next/server";
import { authenticateRequest, handleRouteError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await authenticateRequest(request);
    return NextResponse.json({ user });
  } catch (err) {
    return handleRouteError(err);
  }
}
