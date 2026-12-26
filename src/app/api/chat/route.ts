import { stepCountIs, streamText, type ModelMessage } from "ai";
import * as z from "zod/v4";
import {
  extractSpokenAllergens,
  extractSpokenBudgetRupees,
  isExplicitOrderApproval,
} from "@/agent/approval";
import {
  isTransientProviderError,
  resolveFallbackModel,
  resolveLanguageModel,
} from "@/agent/llm";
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

const HISTORY_WINDOW = 8;

const GREETING_RE = /^(?:hi|hello|hey|namaste|good (?:morning|afternoon|evening)|hola)[!.\s]*$/i;
const VIEW_CART_RE = /^(?:view|show|check|open|my)\s+(?:my\s+)?cart[.!?]*$/i;
const TRACK_ORDER_RE = /^(?:track|status(?:\s+of)?)\s+(?:order\s+)?(ord_[a-z0-9]+)[.!?]*$/i;
const CANCEL_ORDER_RE = /^(?:cancel)\s+(?:order\s+)?(ord_[a-z0-9]+)[.!?]*$/i;

const ChatRequestSchema = z.strictObject({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      })
    )
    .min(1)
    .max(40),
});

function formatFastPathCart(cart: Record<string, unknown>): string {
  const items = Array.isArray(cart.items) ? cart.items : [];
  if (items.length === 0) {
    return "Your cart is empty. Tell me what you feel like eating and I will find safe options.";
  }
  const total = Number(cart.total_rupees ?? 0);
  const count = Number(cart.item_count ?? items.length);
  const eta = cart.eta_minutes;
  const sep = cart.delivered_separately
    ? " Items from multiple restaurants will be delivered separately."
    : "";
  return `You have ${count} item${count === 1 ? "" : "s"} in your cart totaling ₹${total}${
    eta ? ` (ETA up to ${eta} min)` : ""
  }.${sep} Ask me to preview the order whenever you are ready.`;
}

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

  const nonEmptyMessages = body.messages.filter((m) => m.content.trim().length > 0);
  if (nonEmptyMessages.length === 0) {
    return handleRouteError(
      new z.ZodError([
        {
          code: "custom",
          path: ["messages"],
          message: "At least one non-empty message is required.",
        },
      ])
    );
  }

  const userMessages = nonEmptyMessages.filter((m) => m.role === "user");
  const lastUserMessage = userMessages[userMessages.length - 1]?.content?.trim() ?? "";

  const mcpUrl = resolveMcpUrl(request);
  const encoder = new TextEncoder();

  // ---- Zero-token code fast paths (still call real /mcp tools, zero DB shortcuts) ----
  const isGreeting = GREETING_RE.test(lastUserMessage);
  const isViewCart = VIEW_CART_RE.test(lastUserMessage);
  const trackMatch = TRACK_ORDER_RE.exec(lastUserMessage);
  const cancelMatch = CANCEL_ORDER_RE.exec(lastUserMessage);

  if (isGreeting || isViewCart || trackMatch || cancelMatch) {
    const startedAt = Date.now();
    const fastStream = new ReadableStream({
      async start(controller) {
        const send = (ev: Record<string, unknown>) =>
          controller.enqueue(encoder.encode(`${JSON.stringify(ev)}\n`));

        let mcpSession: Awaited<ReturnType<typeof connectGenieToMcp>> | null = null;
        try {
          if (isGreeting) {
            send({
              type: "text-delta",
              text: `Hi! What would you like to eat in ${user.city}? I'll keep everything within your ${user.diet} profile${
                user.allergens.length > 0 ? ` and block ${user.allergens.join(", ")}` : ""
              }.`,
            });
            send({
              type: "done",
              model: "code/fast-path",
              latencyMs: Date.now() - startedAt,
              toolCalls: 0,
              usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
            });
            return;
          }

          mcpSession = await connectGenieToMcp({
            mcpUrl,
            bearerToken: token,
            onToolStart: (ev) => send({ type: "tool-call", ...ev }),
            onToolEnd: (ev) => {
              send({ type: "tool-result", ...ev });
              if (ev.status === "ok" && ev.toolName === "view_cart") {
                send({ type: "cart-updated", cart: ev.result });
              }
              if (ev.status === "ok" && ev.toolName === "cancel_order") {
                send({ type: "order-updated", order: ev.result });
              }
            },
          });

          if (isViewCart) {
            const res = (await mcpSession.tools.view_cart.execute?.({}, {
              toolCallId: "fp_view_cart",
              messages: [],
            } as never)) as Record<string, unknown>;
            send({ type: "text-delta", text: formatFastPathCart(res ?? {}) });
          } else if (trackMatch) {
            const res = (await mcpSession.tools.track_order.execute?.(
              { order_id: trackMatch[1] },
              { toolCallId: "fp_track_order", messages: [] } as never
            )) as Record<string, unknown>;
            const errMsg = (res?.error as { message?: string } | undefined)?.message;
            send({
              type: "text-delta",
              text: errMsg
                ? errMsg
                : `Order ${String(res.order_id)} from ${String(res.restaurant_name)} is ${String(res.status)}${
                    res.remaining_eta_minutes ? ` (~${String(res.remaining_eta_minutes)} min remaining)` : ""
                  }.`,
            });
          } else if (cancelMatch) {
            const res = (await mcpSession.tools.cancel_order.execute?.(
              { order_id: cancelMatch[1] },
              { toolCallId: "fp_cancel_order", messages: [] } as never
            )) as Record<string, unknown>;
            const errMsg = (res?.error as { message?: string } | undefined)?.message;
            send({
              type: "text-delta",
              text: errMsg
                ? errMsg
                : `Order ${String(res.order_id)} has been cancelled.`,
            });
          }

          send({
            type: "done",
            model: "code/fast-path",
            latencyMs: Date.now() - startedAt,
            toolCalls: mcpSession.traces.length,
            usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
          });
        } catch (err) {
          send({
            type: "error",
            message: err instanceof Error ? err.message : "Fast-path request failed.",
          });
        } finally {
          if (mcpSession) await mcpSession.close();
          try {
            controller.close();
          } catch {
            // client closed
          }
        }
      },
    });

    return new Response(fastStream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  let resolvedModel;
  try {
    resolvedModel = resolveLanguageModel();
  } catch (err) {
    return handleRouteError(err);
  }

  // Extract additive session allergen restrictions across ALL user turns (never drop a restriction).
  const extraAllergens = [
    ...new Set(userMessages.flatMap((m) => extractSpokenAllergens(m.content))),
  ];
  // Extract spoken budget ONLY from the latest user message so earlier limits never leak.
  const spokenMaxBudget = extractSpokenBudgetRupees(lastUserMessage);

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

  // Trim LLM conversation history to the last HISTORY_WINDOW non-empty messages to cut token cost.
  const modelMessages: ModelMessage[] = nonEmptyMessages
    .slice(-HISTORY_WINDOW)
    .map((m) => ({
      role: m.role,
      content: m.content,
    }));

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

        const runAttempt = async (activeModel: typeof resolvedModel) => {
          let emittedText = false;
          let streamErrorMsg: string | null = null;

          const result = streamText({
            model: activeModel.model,
            system,
            messages: modelMessages,
            tools: mcpSession!.tools,
            stopWhen: stepCountIs(MAX_AGENT_STEPS),
          });

          for await (const part of result.fullStream) {
            if (part.type === "text-delta") {
              emittedText = true;
              sendEvent({ type: "text-delta", text: part.text });
            } else if (part.type === "error") {
              streamErrorMsg =
                part.error instanceof Error ? part.error.message : String(part.error);
            }
          }

          const usage = await result.totalUsage;
          return { emittedText, streamErrorMsg, usage };
        };

        let activeModel = resolvedModel;
        let attempt = await runAttempt(activeModel);

        // Transparently fail over once on transient provider errors (429 / 503 / high demand)
        // when no text was emitted yet and a fallback provider API key is configured.
        if (
          attempt.streamErrorMsg &&
          !attempt.emittedText &&
          isTransientProviderError(attempt.streamErrorMsg)
        ) {
          const fallback = resolveFallbackModel(resolvedModel.provider);
          if (fallback) {
            activeModel = fallback;
            attempt = await runAttempt(fallback);
          }
        }

        if (attempt.streamErrorMsg) {
          sendEvent({ type: "error", message: attempt.streamErrorMsg });
        } else if (!attempt.emittedText) {
          // Never leave a blank assistant bubble when the step cap is reached mid-loop.
          const lastTool = mcpSession.traces[mcpSession.traces.length - 1];
          const fallbackText =
            lastTool?.status === "error"
              ? `I couldn't complete that step (${lastTool.errorCode ?? "tool error"}). Please try specifying the exact dish ID or restaurant.`
              : "I ran out of steps while searching. Please name the exact dish or dish ID (for example, D1803) and I'll add it right away.";
          sendEvent({ type: "text-delta", text: fallbackText });
        }

        sendEvent({
          type: "done",
          model: `${activeModel.provider}/${activeModel.modelName}`,
          latencyMs: Date.now() - startedAt,
          toolCalls: mcpSession.traces.length,
          usage: {
            inputTokens: attempt.usage?.inputTokens ?? 0,
            outputTokens: attempt.usage?.outputTokens ?? 0,
            totalTokens: attempt.usage?.totalTokens ?? 0,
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
