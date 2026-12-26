import { stepCountIs, streamText, type ModelMessage } from "ai";
import * as z from "zod/v4";
import {
  extractSpokenAllergens,
  extractSpokenBudgetRupees,
  isExplicitOrderApproval,
} from "@/agent/approval";
import { resolveLanguageModel } from "@/agent/llm";
import { connectGenieToMcp, resolveMcpUrl } from "@/agent/mcp-client";
import { buildGenieSystemPrompt } from "@/agent/prompt";
import { MAX_AGENT_STEPS } from "@/domain/constants";
import {
  getActiveConfirmationForUser,
  markLatestConfirmationApproved,
} from "@/domain/orders";
import { authenticateRequest, handleRouteError, parseJsonBody } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ChatRequestSchema = z.strictObject({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(4000),
      })
    )
    .min(1)
    .max(40),
});

export async function POST(request: Request) {
  let user;
  let token;
  let body;
  try {
    ({ user, token } = await authenticateRequest(request));
    body = await parseJsonBody(request, ChatRequestSchema);
  } catch (err) {
    return handleRouteError(err);
  }

  let resolvedModel;
  try {
    resolvedModel = resolveLanguageModel();
  } catch (err) {
    return handleRouteError(err);
  }

  const userMessages = body.messages.filter((m) => m.role === "user");
  const lastUserMessage = userMessages[userMessages.length - 1]?.content ?? "";

  // Extract additive session restrictions across all user turns in this conversation.
  const extraAllergens = [
    ...new Set(userMessages.flatMap((m) => extractSpokenAllergens(m.content))),
  ];
  // Use the most recent explicit spoken budget limit (if any).
  let spokenMaxBudget: number | null = null;
  for (const m of userMessages) {
    const found = extractSpokenBudgetRupees(m.content);
    if (found !== null) spokenMaxBudget = found;
  }

  // Server-side approval gate: only a clear affirmative WITHOUT edits approves the active preview.
  if (isExplicitOrderApproval(lastUserMessage)) {
    await markLatestConfirmationApproved(user.id);
  }

  const activeConfirmation = await getActiveConfirmationForUser(user.id);
  const approvalState = {
    hasActivePreview: Boolean(activeConfirmation),
    approvedFirst: Boolean(activeConfirmation?.approvedAt),
    requiresHighValueConfirmation: Boolean(
      activeConfirmation?.requiresHighValueConfirmation
    ),
    approvedHighValue: Boolean(activeConfirmation?.approvedHighValueAt),
  };

  const mcpUrl = resolveMcpUrl(request);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const sendEvent = (event: Record<string, unknown>) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      let mcpSession: Awaited<ReturnType<typeof connectGenieToMcp>> | null = null;
      const startedAt = Date.now();

      try {
        mcpSession = await connectGenieToMcp({
          mcpUrl,
          bearerToken: token,
          extraAllergens,
          spokenMaxBudget,
          onToolStart: (ev) => {
            sendEvent({ type: "tool-call", ...ev });
          },
          onToolEnd: (ev) => {
            sendEvent({ type: "tool-result", ...ev });
            if (
              ev.status === "ok" &&
              (ev.toolName === "add_to_cart" ||
                ev.toolName === "remove_from_cart" ||
                ev.toolName === "view_cart")
            ) {
              sendEvent({ type: "cart-updated", cart: ev.result });
            }
            if (ev.status === "ok" && ev.toolName === "preview_order") {
              sendEvent({ type: "preview", preview: ev.result });
            }
            if (ev.status === "ok" && ev.toolName === "place_order") {
              sendEvent({ type: "order-placed", order: ev.result });
            }
            if (ev.status === "ok" && ev.toolName === "cancel_order") {
              sendEvent({ type: "order-updated", order: ev.result });
            }
          },
        });

        const system = buildGenieSystemPrompt(user, {
          extraAllergens,
          spokenMaxBudget,
          approvalState,
        });

        const modelMessages: ModelMessage[] = body.messages.map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const result = streamText({
          model: resolvedModel.model,
          system,
          messages: modelMessages,
          tools: mcpSession.tools,
          stopWhen: stepCountIs(MAX_AGENT_STEPS),
        });

        for await (const part of result.fullStream) {
          if (part.type === "text-delta") {
            sendEvent({ type: "text-delta", text: part.text });
          } else if (part.type === "error") {
            const msg =
              part.error instanceof Error ? part.error.message : String(part.error);
            sendEvent({ type: "error", message: msg });
          }
        }

        const usage = await result.totalUsage;
        sendEvent({
          type: "done",
          model: `${resolvedModel.provider}/${resolvedModel.modelName}`,
          latencyMs: Date.now() - startedAt,
          toolCalls: mcpSession.traces.length,
          usage: {
            inputTokens: usage?.inputTokens ?? 0,
            outputTokens: usage?.outputTokens ?? 0,
            totalTokens: usage?.totalTokens ?? 0,
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Agent request failed.";
        sendEvent({ type: "error", message });
      } finally {
        if (mcpSession) {
          await mcpSession.close();
        }
        closed = true;
        try {
          controller.close();
        } catch {
          // Client disconnected
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
