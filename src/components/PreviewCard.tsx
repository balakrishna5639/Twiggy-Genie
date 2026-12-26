"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, MapPin } from "lucide-react";
import type { OrderPreview } from "@/lib/client-types";

interface PreviewCardProps {
  preview: OrderPreview;
  needsSecondConfirm: boolean;
  confirming: boolean;
  placedOrderIds?: string[];
  error?: string | null;
  onConfirm: (preview: OrderPreview) => void;
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function PreviewCard({
  preview,
  needsSecondConfirm,
  confirming,
  placedOrderIds,
  error,
  onConfirm,
}: PreviewCardProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isPlaced = Boolean(placedOrderIds && placedOrderIds.length > 0);
  const expiresMs = new Date(preview.expires_at).getTime();
  const msRemaining = Number.isFinite(expiresMs) ? expiresMs - nowMs : 0;
  const isExpired = !isPlaced && msRemaining <= 0;

  useEffect(() => {
    if (isPlaced) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isPlaced]);

  return (
    <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--ink)]">
            {preview.delivered_separately && preview.restaurants
              ? `Order preview · ${preview.restaurants.length} restaurants (delivered separately)`
              : `Order preview · ${preview.restaurant.name}`}
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--ink-muted)] tabular">
            <span className="truncate">{preview.confirmation_id}</span>
            {!isPlaced && (
              <span
                className="font-medium"
                style={{
                  color: isExpired
                    ? "var(--danger-ink)"
                    : msRemaining < 60_000
                      ? "var(--warn-ink)"
                      : "var(--ink-muted)",
                }}
              >
                {isExpired ? "Expired" : `Expires in ${formatCountdown(msRemaining)}`}
              </span>
            )}
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--ink)] tabular">
          <Clock className="h-3 w-3" />
          {preview.delivered_separately ? `Up to ${preview.eta_minutes} min` : `${preview.eta_minutes} min`}
        </span>
      </div>

      <div className="mt-3 divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {preview.restaurants && preview.restaurants.length > 1
          ? preview.restaurants.map((group) => (
              <div
                key={group.id}
                className="border-l-2 py-2 pl-3"
                style={{ borderLeftColor: "var(--accent)" }}
              >
                <div className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--ink-muted)] tabular">
                  <span className="text-[var(--ink)]">{group.name}</span>
                  <span>
                    {group.eta_minutes} min · ₹{group.subtotal_rupees}
                  </span>
                </div>
                {group.items.map((item) => (
                  <div key={item.dish_id} className="flex items-center justify-between py-0.5 text-xs">
                    <span className="text-[var(--ink)]">
                      {item.quantity} × {item.name}{" "}
                      <span className="text-[var(--ink-muted)]">({item.dish_id})</span>
                    </span>
                    <span className="font-medium text-[var(--ink)] tabular">₹{item.line_total}</span>
                  </div>
                ))}
              </div>
            ))
          : preview.items.map((item) => (
              <div key={item.dish_id} className="flex items-center justify-between py-2 text-xs">
                <span className="text-[var(--ink)]">
                  {item.quantity} × {item.name}{" "}
                  <span className="text-[var(--ink-muted)]">({item.dish_id})</span>
                </span>
                <span className="font-medium text-[var(--ink)] tabular">₹{item.line_total}</span>
              </div>
            ))}
      </div>

      <div className="mt-3 space-y-2 text-xs">
        <div className="flex items-center gap-1.5 text-[var(--ink-muted)]">
          <MapPin className="h-3.5 w-3.5 shrink-0" />
          <span>{preview.delivery_address}</span>
        </div>

        <div className="flex items-center justify-between text-sm font-semibold text-[var(--ink)] tabular">
          <span>Server total</span>
          <span>₹{preview.total_rupees}</span>
        </div>

        {preview.warnings.length > 0 && (
          <div
            className="space-y-1 rounded-lg px-3 py-2 text-xs"
            style={{ backgroundColor: "var(--warn-bg)", color: "var(--warn-ink)" }}
          >
            {preview.warnings.map((w, i) => (
              <div key={i} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div
            className="rounded-lg px-3 py-2 text-xs"
            style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger-ink)" }}
          >
            {error}
          </div>
        )}

        {isPlaced ? (
          <div
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium"
            style={{ backgroundColor: "var(--ok-bg)", color: "var(--ok-ink)" }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              {placedOrderIds!.length > 1
                ? `Orders placed separately (${placedOrderIds!.join(", ")})`
                : `Order placed (${placedOrderIds![0]})`}
            </span>
          </div>
        ) : (
          <button
            type="button"
            disabled={confirming || isExpired}
            onClick={() => onConfirm(preview)}
            className="mt-1 w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-45"
          >
            {isExpired
              ? "Preview expired — ask to preview again"
              : confirming
                ? "Confirming..."
                : needsSecondConfirm
                  ? `Confirm high-value order (₹${preview.total_rupees})`
                  : `Confirm order (₹${preview.total_rupees})`}
          </button>
        )}
      </div>
    </div>
  );
}
