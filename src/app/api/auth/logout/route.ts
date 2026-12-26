import { NextResponse } from "next/server";
import { revokeToken } from "@/domain/auth";
import { clearSessionCookie, extractTokenFromRequest, handleRouteError } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const token = extractTokenFromRequest(request);
    if (token) {
      await revokeToken(token);
    }
    const response = NextResponse.json({ ok: true });
    clearSessionCookie(response);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
