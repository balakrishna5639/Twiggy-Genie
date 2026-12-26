"use client";

import { useEffect, useState } from "react";
import { Check, Clock, PackageCheck, XCircle } from "lucide-react";
import type { OrderRecord, OrderStatus } from "@/lib/client-types";

const STEPS: { key: OrderStatus; label: string }[] = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "On the way" },
  { key: "DELIVERED", label: "Delivered" },
];

interface OrderTrackerProps {
  order: OrderRecord;
  token: string;
  onOrderChange: (order: OrderRecord) => void;
}

export function OrderTracker({ order, token, onOrderChange }: OrderTrackerProps) {
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (order.status === "DELIVERED" || order.status === "CANCELLED") return;
    const controller = new AbortController();

    async function connectSse() {
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(order.order_id)}/stream`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const eventLine = frame.split("\n").find((l) => l.startsWith("event:"));
            const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
            if (!eventLine || !dataLine) continue;
            if (eventLine.slice(6).trim() === "order") {
              try {
                const updated = JSON.parse(dataLine.slice(5).trim()) as OrderRecord;
                onOrderChange(updated);
              } catch {
                // Ignore malformed keepalive frames
              }
            }
          }
        }
      } catch {
        // Closed on unmount or terminal state
      }
    }

    void connectSse();
    return () => controller.abort();
  }, [order.order_id, order.status, token, onOrderChange]);

  async function handleCancel() {
    setError(null);
    setCancelling(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.order_id)}/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not cancel this order.");
      } else {
        onOrderChange(data as OrderRecord);
      }
    } catch {
      setError("Network error while cancelling the order.");
    } finally {
      setCancelling(false);
    }
  }

  const currentIdx = STEPS.findIndex((s) => s.key === order.status);
  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2">
          {order.status === "CANCELLED" ? (
            <XCircle className="h-4 w-4 text-[var(--danger-ink)]" />
          ) : (
            <PackageCheck className="h-4 w-4 text-[var(--accent)]" />
          )}
          <h2 className="text-sm font-semibold text-[var(--ink)]">Active order</h2>
        </div>
        <span className="text-xs text-[var(--ink-muted)] tabular">{order.order_id}</span>
      </div>

      <div className="space-y-4 px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-[var(--ink)]">{order.restaurant_name}</p>
            <p className="text-xs text-[var(--ink-muted)] tabular">
              {order.items.reduce((sum, i) => sum + i.quantity, 0)} items · ₹{order.total_rupees}
            </p>
          </div>
          {order.status !== "DELIVERED" && order.status !== "CANCELLED" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--ink)] tabular">
              <Clock className="h-3 w-3" />
              {order.remaining_eta_minutes} min
            </span>
          )}
        </div>

        {order.status === "CANCELLED" ? (
          <div
            className="rounded-lg px-3 py-2 text-xs font-medium"
            style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger-ink)" }}
          >
            This order was cancelled.
          </div>
        ) : (
          <div className="space-y-2">
            {STEPS.map((step, idx) => {
              const done = idx < currentIdx || order.status === "DELIVERED";
              const active = idx === currentIdx && order.status !== "DELIVERED";
              return (
                <div key={step.key} className="flex items-center gap-2.5 text-xs">
                  <div
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                    style={{
                      backgroundColor: done
                        ? "var(--ok-ink)"
                        : active
                          ? "var(--accent)"
                          : "var(--surface)",
                      borderColor: done
                        ? "var(--ok-ink)"
                        : active
                          ? "var(--accent)"
                          : "var(--border-strong)",
                      color: done || active ? "#ffffff" : "var(--ink-muted)",
                    }}
                  >
                    {done ? <Check className="h-3 w-3" /> : <span className="text-[10px]">{idx + 1}</span>}
                  </div>
                  <span
                    className={
                      done || active ? "font-medium text-[var(--ink)]" : "text-[var(--ink-muted)]"
                    }
                  >
                    {step.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {error && (
          <p className="text-xs text-[var(--danger-ink)]">{error}</p>
        )}

        {canCancel && (
          <button
            type="button"
            disabled={cancelling}
            onClick={handleCancel}
            className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs font-medium text-[var(--ink)] hover:border-[var(--danger-ink)] hover:text-[var(--danger-ink)] disabled:opacity-50"
          >
            {cancelling ? "Cancelling..." : "Cancel order"}
          </button>
        )}
      </div>
    </section>
  );
}
