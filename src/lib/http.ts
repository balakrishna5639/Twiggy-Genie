import { NextResponse } from "next/server";
import * as z from "zod/v4";
import { requireUserFromToken, type AuthenticatedUser } from "@/domain/auth";
import { DomainError, isDomainError } from "@/domain/errors";

export const SESSION_COOKIE_NAME = "twiggy_token";

export function extractTokenFromRequest(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieHeader = request.headers.get("cookie");
  if (cookieHeader) {
    for (const part of cookieHeader.split(";")) {
      const idx = part.indexOf("=");
      if (idx === -1) continue;
      const key = part.slice(0, idx).trim();
      if (key === SESSION_COOKIE_NAME) {
        const val = decodeURIComponent(part.slice(idx + 1).trim());
        if (val) return val;
      }
    }
  }
  return null;
}

export async function authenticateRequest(request: Request): Promise<{
  user: AuthenticatedUser;
  token: string;
}> {
  const token = extractTokenFromRequest(request);
  const user = await requireUserFromToken(token);
  return { user, token: token! };
}

export function handleRouteError(err: unknown): NextResponse {
  if (isDomainError(err)) {
    return NextResponse.json(err.toJSON(), { status: err.httpStatus });
  }
  if (err instanceof z.ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "),
          safe_next_step: "Fix the invalid request fields and retry.",
        },
      },
      { status: 400 }
    );
  }
  if (err instanceof SyntaxError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Request body must be valid JSON.",
          safe_next_step: "Send valid JSON with Content-Type: application/json.",
        },
      },
      { status: 400 }
    );
  }
  console.error("Unhandled API error:", err);
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred.",
        safe_next_step: "Try again shortly or check server logs.",
      },
    },
    { status: 500 }
  );
}

export async function parseJsonBody<T extends z.ZodType>(
  request: Request,
  schema: T
): Promise<z.infer<T>> {
  const raw: unknown = await request.json();
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw parsed.error;
  }
  return parsed.data;
}

export function setSessionCookie(response: NextResponse, token: string, expiresAt: Date): void {
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export { DomainError };
