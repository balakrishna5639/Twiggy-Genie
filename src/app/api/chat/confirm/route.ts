import { NextResponse } from "next/server";
import * as z from "zod/v4";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { resolveMcpUrl } from "@/agent/mcp-client";
import { markLatestConfirmationApproved } from "@/domain/orders";
import { authenticateRequest, handleRouteError, parseJsonBody } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ConfirmButtonSchema = z.strictObject({
  confirmation_id: z.string().min(1).max(120),
  confirm_high_value: z.boolean().default(false),
});

/**
 * Explicit Confirm button handler for the Genie UI.
 * Records user approval in Postgres, and places the order via the real /mcp endpoint
 * only once required confirmations (1st approval, plus 2nd approval above ₹2,000) are complete.
 */
export async function POST(request: Request) {
  try {
    const { user, token } = await authenticateRequest(request);
    const body = await parseJsonBody(request, ConfirmButtonSchema);

    const approval = await markLatestConfirmationApproved(user.id);
    if (!approval || approval.confirmationId !== body.confirmation_id) {
      return NextResponse.json(
        {
          error: {
            code: "CONFIRMATION_STALE",
            message: "This order preview is no longer active or has expired.",
            safe_next_step: "Ask Genie for a fresh order preview before confirming.",
          },
        },
        { status: 409 }
      );
    }

    // Above ₹2,000 requires a SECOND explicit button click.
    if (approval.requiresHighValueConfirmation && !approval.approvedHighValue) {
      return NextResponse.json({
        status: "high_value_confirmation_required",
        confirmation_id: approval.confirmationId,
        message:
          "This order is above ₹2,000. Please confirm a second time to place the order.",
      });
    }

    // Place through the real MCP server (/mcp) — never bypass MCP.
    const client = new Client({ name: "twiggy-genie-confirm", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(resolveMcpUrl(request)), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-twiggy-agent": "genie",
        },
      },
    });
    await client.connect(transport);
    try {
      const result = await client.callTool({
        name: "place_order",
        arguments: {
          confirmation_id: body.confirmation_id,
          confirm_high_value: body.confirm_high_value || approval.approvedHighValue,
        },
      });

      const contentArr = Array.isArray(result.content) ? result.content : [];
      const firstText = contentArr.find(
        (c): c is { type: "text"; text: string } =>
          typeof c === "object" && c !== null && "type" in c && c.type === "text"
      );
      const parsed =
        result.structuredContent ??
        (firstText ? JSON.parse(firstText.text) : { ok: !result.isError });

      if (result.isError) {
        return NextResponse.json(parsed, { status: 409 });
      }
      return NextResponse.json({ status: "placed", order: parsed }, { status: 201 });
    } finally {
      await client.close();
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
