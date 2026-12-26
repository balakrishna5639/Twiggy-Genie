import { NextResponse } from "next/server";
import { signupUser } from "@/domain/auth";
import { SignupInputSchema } from "@/domain/schemas";
import { handleRouteError, parseJsonBody, setSessionCookie } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request, SignupInputSchema);
    const result = await signupUser(body);
    const response = NextResponse.json(
      { user: result.user, token: result.token, expires_at: result.expiresAt },
      { status: 201 }
    );
    setSessionCookie(response, result.token, new Date(result.expiresAt));
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
