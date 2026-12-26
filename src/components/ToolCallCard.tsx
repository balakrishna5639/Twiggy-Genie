"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, Loader2, Wrench } from "lucide-react";
import type { ToolTraceItem } from "@/lib/client-types";

function summarizeResult(trace: ToolTraceItem): string {
  if (trace.status === "pending") return "Running";
  const res = trace.result as Record<string, unknown> | undefined;
  if (trace.status === "error") {
    const errObj = res?.error as { code?: string; message?: string } | undefined;
    return errObj?.code || trace.errorCode || "Error";
  }
  if (!res || typeof res !== "object") return "Done";
  if (trace.toolName === "search_restaurants" && Array.isArray(res.restaurants)) {
    return `${res.restaurants.length} of ${String(res.total ?? res.restaurants.length)} restaurants`;
  }
  if (trace.toolName === "get_menu" && Array.isArray(res.dishes)) {
    return `${res.dishes.length} dishes`;
  }
  if (
    (trace.toolName === "add_to_cart" ||
      trace.toolName === "remove_from_cart" ||
      trace.toolName === "view_cart") &&
    typeof res.total_rupees === "number"
  ) {
    return `${String(res.item_count ?? 0)} items, ₹${res.total_rupees}`;
  }
  if (trace.toolName === "preview_order" && typeof res.total_rupees === "number") {
    return `Preview ₹${res.total_rupees}`;
  }
  if ((trace.toolName === "place_order" || trace.toolName === "track_order" || trace.toolName === "cancel_order") && typeof res.status === "string") {
    return res.status;
  }
  return "Completed";
}

export function ToolCallCard({ trace }: { trace: ToolTraceItem }) {
  const [open, setOpen] = useState(false);

  return (
    <div
      className="rounded-lg border text-xs transition-colors"
      style={{
        borderColor: trace.status === "error" ? "#f1c4c4" : "var(--border)",
        backgroundColor: trace.status === "error" ? "var(--danger-bg)" : "var(--surface-subtle)",
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
      >
        {trace.status === "pending" ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--ink-muted)]" />
        ) : trace.status === "error" ? (
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger-ink)]" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--ok-ink)]" />
        )}
        <Wrench className="h-3 w-3 shrink-0 text-[var(--ink-muted)]" />
        <span className="font-medium text-[var(--ink)]">{trace.toolName}</span>
        <span
          className="ml-auto truncate text-[var(--ink-muted)] tabular"
          style={{
            color:
              trace.status === "error"
                ? "var(--danger-ink)"
                : trace.status === "ok"
                  ? "var(--ink-muted)"
                  : undefined,
          }}
        >
          {summarizeResult(trace)}
          {trace.durationMs !== undefined ? ` (${trace.durationMs}ms)` : ""}
        </span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
        )}
      </button>

      {open && (
        <div
          className="space-y-2 border-t px-2.5 py-2 text-[11px] leading-relaxed"
          style={{ borderColor: "var(--border)" }}
        >
          <div>
            <div className="mb-0.5 font-medium text-[var(--ink-muted)]">Arguments</div>
            <pre className="max-h-36 overflow-auto rounded bg-white p-2 text-[var(--ink)]">
              {JSON.stringify(trace.args, null, 2)}
            </pre>
          </div>
          {trace.result !== undefined && (
            <div>
              <div className="mb-0.5 font-medium text-[var(--ink-muted)]">Result</div>
              <pre className="max-h-48 overflow-auto rounded bg-white p-2 text-[var(--ink)]">
                {JSON.stringify(trace.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
