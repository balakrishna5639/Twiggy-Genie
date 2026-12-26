import { NextResponse } from "next/server";
import { loginUser } from "@/domain/auth";
import { LoginInputSchema } from "@/domain/schemas";
import { handleRouteError, parseJsonBody, setSessionCookie } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request, LoginInputSchema);
    const result = await loginUser(body);
    const response = NextResponse.json({
      user: result.user,
      token: result.token,
      expires_at: result.expiresAt,
    });
    setSessionCookie(response, result.token, new Date(result.expiresAt));
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
