"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, Loader2, Wrench } from "lucide-react";
import { ToolCallCard } from "./ToolCallCard";
import type { ToolTraceItem } from "@/lib/client-types";

interface ToolTraceGroupProps {
  toolCalls: ToolTraceItem[];
  streaming?: boolean;
}

export function ToolTraceGroup({ toolCalls, streaming = false }: ToolTraceGroupProps) {
  const [expanded, setExpanded] = useState(false);
  if (toolCalls.length === 0) return null;

  const hasPending = toolCalls.some((t) => t.status === "pending");
  const errorCount = toolCalls.filter((t) => t.status === "error").length;
  const totalMs = toolCalls.reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
  const label = `${toolCalls.length} tool call${toolCalls.length === 1 ? "" : "s"}`;

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition-colors hover:border-[var(--border-strong)]"
        style={{
          borderColor: errorCount > 0 ? "#efc3c3" : "var(--border)",
          backgroundColor: errorCount > 0 ? "var(--danger-bg)" : "var(--surface-subtle)",
          color: errorCount > 0 ? "var(--danger-ink)" : "var(--ink-muted)",
        }}
      >
        {hasPending || (streaming && toolCalls.some((t) => t.status === "pending")) ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : errorCount > 0 ? (
          <AlertCircle className="h-3.5 w-3.5 text-[var(--danger-ink)]" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--ok-ink)]" />
        )}
        <Wrench className="h-3 w-3 opacity-75" />
        <span className="font-medium text-[var(--ink)]">{label}</span>
        {totalMs > 0 && <span className="tabular">{(totalMs / 1000).toFixed(1)}s</span>}
        {errorCount > 0 && (
          <span className="font-medium text-[var(--danger-ink)]">
            {errorCount} blocked
          </span>
        )}
        <span className="ml-0.5 text-[11px]">{expanded ? "Hide trace" : "View trace"}</span>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </button>

      {expanded && (
        <div className="space-y-1.5 pl-1">
          {toolCalls.map((tc) => (
            <ToolCallCard key={tc.id} trace={tc} />
          ))}
        </div>
      )}
    </div>
  );
}
