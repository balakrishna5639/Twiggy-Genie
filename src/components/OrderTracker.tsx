"use client";

import { useEffect, useState } from "react";
import { Check, Clock, PackageCheck, RotateCcw, XCircle } from "lucide-react";
import type { OrderRecord, OrderStatus } from "@/lib/client-types";

const STEPS: { key: OrderStatus; label: string }[] = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "On the way" },
  { key: "DELIVERED", label: "Delivered" },
];

function formatTime(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

interface OrderTrackerProps {
  order: OrderRecord;
  token: string;
  onOrderChange: (order: OrderRecord) => void;
  onReorder?: (order: OrderRecord) => Promise<void>;
}

export function OrderTracker({ order, token, onOrderChange, onReorder }: OrderTrackerProps) {
  const [cancelling, setCancelling] = useState(false);
  const [reordering, setReordering] = useState(false);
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

  async function handleReorder() {
    if (!onReorder) return;
    setError(null);
    setReordering(true);
    try {
      await onReorder(order);
    } finally {
      setReordering(false);
    }
  }

  const currentIdx = STEPS.findIndex((s) => s.key === order.status);
  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";
  const isTerminal = order.status === "DELIVERED" || order.status === "CANCELLED";
  const eventTimes = new Map(order.events.map((e) => [e.status, formatTime(e.occurred_at)]));

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          {order.status === "CANCELLED" ? (
            <XCircle className="h-4 w-4 text-[var(--danger-ink)]" />
          ) : (
            <PackageCheck className="h-4 w-4 text-[var(--accent)]" />
          )}
          <h3 className="text-xs font-semibold text-[var(--ink)]">{order.restaurant_name}</h3>
        </div>
        <span className="text-[11px] text-[var(--ink-muted)] tabular">{order.order_id}</span>
      </div>

      <div className="space-y-3 px-4 py-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[var(--ink-muted)] tabular">
            {order.items.reduce((sum, i) => sum + i.quantity, 0)} items · ₹{order.total_rupees}
          </span>
          {!isTerminal && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink)] tabular">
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
            Cancelled{order.cancelled_at ? ` at ${formatTime(order.cancelled_at)} IST` : ""}.
          </div>
        ) : (
          <div className="space-y-1.5">
            {STEPS.map((step, idx) => {
              const done = idx < currentIdx || order.status === "DELIVERED";
              const active = idx === currentIdx && order.status !== "DELIVERED";
              const timestamp = eventTimes.get(step.key);
              return (
                <div key={step.key} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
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
                      {done ? <Check className="h-2.5 w-2.5" /> : null}
                    </div>
                    <span
                      className={
                        done || active
                          ? "font-medium text-[var(--ink)]"
                          : "text-[var(--ink-muted)]"
                      }
                    >
                      {step.label}
                    </span>
                  </div>
                  {timestamp && (
                    <span className="text-[11px] text-[var(--ink-muted)] tabular">{timestamp}</span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {error && <p className="text-xs text-[var(--danger-ink)]">{error}</p>}

        <div className="flex gap-2">
          {canCancel && (
            <button
              type="button"
              disabled={cancelling}
              onClick={handleCancel}
              className="flex-1 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--danger-ink)] hover:text-[var(--danger-ink)] disabled:opacity-50"
            >
              {cancelling ? "Cancelling..." : "Cancel order"}
            </button>
          )}
          {onReorder && isTerminal && (
            <button
              type="button"
              disabled={reordering}
              onClick={() => void handleReorder()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              {reordering ? "Adding..." : "Reorder"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
