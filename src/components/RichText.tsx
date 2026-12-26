"use client";

import type { ReactNode } from "react";

/**
 * Lightweight, XSS-safe inline markdown renderer (no dangerouslySetInnerHTML).
 * Handles **bold**, bullet lists, numbered lists, and subtle inline dish/restaurant IDs.
 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Match **bold** or standalone IDs like (D1803) / D1803 / R001
  const pattern = /(\*\*[^*]+\*\*|\b[DR]\d{3,4}\b)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${partIdx++}`} className="font-semibold text-[var(--ink)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else {
      nodes.push(
        <span
          key={`${keyPrefix}-id-${partIdx++}`}
          className="rounded bg-[var(--surface-subtle)] px-1 py-0.5 text-[11px] font-medium text-[var(--ink-muted)] tabular"
        >
          {token}
        </span>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function RichText({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: ReactNode[] = [];
  let listItems: { kind: "ul" | "ol"; items: string[] } | null = null;

  const flushList = (key: string) => {
    if (!listItems) return;
    if (listItems.kind === "ul") {
      blocks.push(
        <ul key={key} className="my-1.5 space-y-1 pl-4 text-sm leading-relaxed text-[var(--ink)] list-disc">
          {listItems.items.map((item, i) => (
            <li key={i}>{renderInline(item, `${key}-${i}`)}</li>
          ))}
        </ul>
      );
    } else {
      blocks.push(
        <ol key={key} className="my-1.5 space-y-1 pl-4 text-sm leading-relaxed text-[var(--ink)] list-decimal">
          {listItems.items.map((item, i) => (
            <li key={i}>{renderInline(item, `${key}-${i}`)}</li>
          ))}
        </ol>
      );
    }
    listItems = null;
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`list-${idx}`);
      return;
    }

    const ulMatch = /^[-*•]\s+(.+)$/.exec(line);
    if (ulMatch) {
      if (!listItems || listItems.kind !== "ul") {
        flushList(`list-${idx}`);
        listItems = { kind: "ul", items: [] };
      }
      listItems.items.push(ulMatch[1]);
      return;
    }

    const olMatch = /^\d+\.\s+(.+)$/.exec(line);
    if (olMatch) {
      if (!listItems || listItems.kind !== "ol") {
        flushList(`list-${idx}`);
        listItems = { kind: "ol", items: [] };
      }
      listItems.items.push(olMatch[1]);
      return;
    }

    flushList(`list-${idx}`);
    blocks.push(
      <p key={`p-${idx}`} className="text-sm leading-relaxed text-[var(--ink)]">
        {renderInline(line, `p-${idx}`)}
      </p>
    );
  });

  flushList("list-end");

  return <div className="space-y-1.5">{blocks}</div>;
}
