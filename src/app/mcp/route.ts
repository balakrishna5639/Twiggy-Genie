import { createMcpHandler } from "@modelcontextprotocol/server";
import { NextResponse } from "next/server";
import { resolveUserFromToken } from "@/domain/auth";
import { createMcpServerForUser } from "@/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handleMcp(request: Request): Promise<Response> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Missing Authorization: Bearer <token> header.",
          safe_next_step: "Call POST /api/eval/token to create a bearer token.",
        },
      },
      {
        status: 401,
        headers: { "WWW-Authenticate": 'Bearer realm="twiggy-mcp"' },
      }
    );
  }

  const rawToken = authHeader.slice(7).trim();
  const user = await resolveUserFromToken(rawToken);
  if (!user) {
    return NextResponse.json(
      {
        error: {
          code: "UNAUTHORIZED",
          message: "Invalid, revoked, or expired bearer token.",
          safe_next_step: "Call POST /api/eval/token for a fresh token or sign in again.",
        },
      },
      {
        status: 401,
        headers: { "WWW-Authenticate": 'Bearer realm="twiggy-mcp", error="invalid_token"' },
      }
    );
  }

  const requireChatApproval = request.headers.get("x-twiggy-agent") === "genie";
  const handler = createMcpHandler(() =>
    createMcpServerForUser(user, { requireChatApproval })
  );

  return handler.fetch(request);
}

export async function POST(request: Request) {
  return handleMcp(request);
}

export async function GET(request: Request) {
  return handleMcp(request);
}

export async function DELETE(request: Request) {
  return handleMcp(request);
}
