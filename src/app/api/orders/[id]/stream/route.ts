import { trackOrder } from "@/domain/orders";
import { authenticateRequest, handleRouteError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Server-Sent Events stream pushing live order lifecycle updates.
 * Automatically stops on DELIVERED or CANCELLED or client disconnect.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  let user;
  let id: string;
  try {
    const auth = await authenticateRequest(request);
    user = auth.user;
    ({ id } = await context.params);
    // Validate ownership immediately before opening the SSE stream.
    await trackOrder(user, id);
  } catch (err) {
    return handleRouteError(err);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let lastStatus = "";
      let closed = false;

      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(interval);
        try {
          controller.close();
        } catch {
          // Stream may already be cancelled by client
        }
      };

      const tick = async () => {
        if (closed) return;
        try {
          const order = await trackOrder(user, id);
          if (order.status !== lastStatus) {
            lastStatus = order.status;
            send("order", order);
          } else {
            send("heartbeat", { status: order.status, remaining_eta_minutes: order.remaining_eta_minutes });
          }
          if (order.status === "DELIVERED" || order.status === "CANCELLED") {
            close();
          }
        } catch {
          close();
        }
      };

      await tick();
      const interval = setInterval(() => {
        void tick();
      }, 5000);

      request.signal.addEventListener("abort", close);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
