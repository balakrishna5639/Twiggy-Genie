import { NextResponse } from "next/server";
import * as z from "zod/v4";
import { syncNeonAuthUser } from "@/domain/auth";
import { DietSchema } from "@/domain/schemas";
import { auth } from "@/lib/auth/server";
import { handleRouteError, setSessionCookie } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SyncPreferencesSchema = z.strictObject({
  diet: DietSchema.optional(),
  allergens: z.array(z.string().min(1).max(40)).max(20).optional(),
  city: z.string().min(2).max(80).optional(),
  budget: z.number().int().min(50).max(100_000).optional(),
});

/**
 * Verifies the active Neon Managed Better Auth session, ensures a matching
 * Twiggy profile row exists in Postgres, and issues a SHA-256 hashed bearer
 * token usable on /mcp and Commerce REST routes.
 */
export async function POST(request: Request) {
  try {
    const { data: session, error } = await auth.getSession();
    if (error || !session?.user || !session.user.email) {
      return NextResponse.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message: "No active Neon Auth session found.",
            safe_next_step: "Sign in or sign up with email and password first.",
          },
        },
        { status: 401 }
      );
    }

    const rawText = await request.text();
    const preferences = rawText.trim()
      ? SyncPreferencesSchema.parse(JSON.parse(rawText))
      : undefined;

    const result = await syncNeonAuthUser(
      {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
      },
      preferences
    );

    const response = NextResponse.json({
      user: result.user,
      token: result.token,
      expires_at: result.expiresAt,
      auth_provider: "neon_auth",
    });
    setSessionCookie(response, result.token, new Date(result.expiresAt));
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function GET() {
  try {
    const { data: session, error } = await auth.getSession();
    if (error || !session?.user) {
      return NextResponse.json({ user: null }, { status: 200 });
    }
    return NextResponse.json({
      user: {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
