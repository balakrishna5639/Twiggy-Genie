import { NextResponse } from "next/server";
import { updateUserProfile } from "@/domain/auth";
import { UpdateProfileInputSchema } from "@/domain/schemas";
import { authenticateRequest, handleRouteError, parseJsonBody } from "@/lib/http";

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

export async function PATCH(request: Request) {
  try {
    const { user } = await authenticateRequest(request);
    const patch = await parseJsonBody(request, UpdateProfileInputSchema);
    const updated = await updateUserProfile(user.id, patch);
    return NextResponse.json({ user: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
