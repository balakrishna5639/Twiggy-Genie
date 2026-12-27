"use client";

import { useState } from "react";
import { Check, Clock, Flame, Loader2, Plus } from "lucide-react";
import type { ToolTraceItem } from "@/lib/client-types";

export interface SurfacedDish {
  id: string;
  name: string;
  restaurantName: string;
  price: number;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  etaMinutes: number;
}

/** Extracts unique compatible dishes directly from MCP tool results (no hallucinated data). */
export function extractDishesFromToolCalls(toolCalls?: ToolTraceItem[]): SurfacedDish[] {
  if (!toolCalls || toolCalls.length === 0) return [];
  const seen = new Set<string>();
  const out: SurfacedDish[] = [];

  for (const tc of toolCalls) {
    if (tc.status !== "ok" || !tc.result || typeof tc.result !== "object") continue;
    const res = tc.result as Record<string, unknown>;

    if (tc.toolName === "search_restaurants" && Array.isArray(res.restaurants)) {
      for (const r of res.restaurants) {
        if (!r || typeof r !== "object") continue;
        const rObj = r as Record<string, unknown>;
        const rName = String(rObj.name ?? rObj.id ?? "");
        if (!Array.isArray(rObj.sample_dishes)) continue;
        for (const d of rObj.sample_dishes) {
          if (!d || typeof d !== "object") continue;
          const dObj = d as Record<string, unknown>;
          const id = String(dObj.id ?? "");
          if (!id || seen.has(id)) continue;
          seen.add(id);
          out.push({
            id,
            name: String(dObj.name ?? id),
            restaurantName: rName,
            price: Number(dObj.price ?? 0),
            vegType: (dObj.veg_type as "veg" | "egg" | "nonveg") ?? "veg",
            jainFriendly: Boolean(dObj.jain_friendly),
            spiceLevel: Number(dObj.spice_level ?? 0),
            allergens: Array.isArray(dObj.allergens) ? dObj.allergens.map(String) : [],
            etaMinutes: Number(dObj.eta_minutes ?? rObj.min_eta_minutes ?? 0),
          });
        }
      }
    }

    if (tc.toolName === "get_menu" && Array.isArray(res.dishes)) {
      const rObj = (res.restaurant as Record<string, unknown> | undefined) ?? {};
      const rName = String(rObj.name ?? rObj.id ?? "");
      for (const d of res.dishes) {
        if (!d || typeof d !== "object") continue;
        const dObj = d as Record<string, unknown>;
        if (dObj.compatible === false) continue;
        const id = String(dObj.id ?? "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push({
          id,
          name: String(dObj.name ?? id),
          restaurantName: rName,
          price: Number(dObj.price ?? 0),
          vegType: (dObj.veg_type as "veg" | "egg" | "nonveg") ?? "veg",
          jainFriendly: Boolean(dObj.jain_friendly),
          spiceLevel: Number(dObj.spice_level ?? 0),
          allergens: Array.isArray(dObj.allergens) ? dObj.allergens.map(String) : [],
          etaMinutes: Number(dObj.eta_minutes ?? 0),
        });
      }
    }
  }

  return out.slice(0, 8);
}

export function SpiceDots({ level }: { level: number }) {
  if (level <= 0) {
    return <span className="text-[11px] text-[var(--ink-muted)]">Mild</span>;
  }
  return (
    <span
      className="inline-flex items-center gap-0.5 text-[11px] text-[var(--ink-muted)]"
      title={`Spice level ${level}/5`}
    >
      <Flame
        className="h-3 w-3"
        style={{ color: level >= 4 ? "var(--accent)" : "var(--ink-muted)" }}
      />
      <span className="tabular">{level}/5</span>
    </span>
  );
}

interface InlineDishListProps {
  dishes: SurfacedDish[];
  onQuickAdd: (dishId: string) => Promise<{ ok: boolean; error?: string }>;
}

export function InlineDishList({ dishes, onQuickAdd }: InlineDishListProps) {
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (dishes.length === 0) return null;

  async function handleAdd(dishId: string) {
    setAddingId(dishId);
    setErrors((prev) => {
      const next = { ...prev };
      delete next[dishId];
      return next;
    });
    try {
      const res = await onQuickAdd(dishId);
      if (res.ok) {
        setAddedIds((prev) => ({ ...prev, [dishId]: true }));
        setTimeout(() => {
          setAddedIds((prev) => {
            const next = { ...prev };
            delete next[dishId];
            return next;
          });
        }, 1800);
      } else if (res.error) {
        setErrors((prev) => ({ ...prev, [dishId]: res.error! }));
      }
    } finally {
      setAddingId(null);
    }
  }

  return (
    <div className="overflow-x-auto pb-2.5">
      <div className="flex gap-2.5">
        {dishes.map((dish) => {
          const isAdding = addingId === dish.id;
          const isAdded = Boolean(addedIds[dish.id]);
          const err = errors[dish.id];
          return (
            <div
              key={dish.id}
              className="flex w-52 shrink-0 flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--canvas)] p-3"
            >
              <div>
                <div className="flex items-start gap-1.5">
                  <span
                    className="mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        dish.vegType === "veg"
                          ? "var(--ok-ink)"
                          : dish.vegType === "egg"
                            ? "#b57c00"
                            : "var(--danger-ink)",
                    }}
                    title={dish.vegType}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--ink)]">{dish.name}</p>
                    <p className="truncate text-[11px] text-[var(--ink-muted)] tabular">
                      {dish.restaurantName} · {dish.id}
                    </p>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--ink-muted)]">
                  <SpiceDots level={dish.spiceLevel} />
                  {dish.etaMinutes > 0 && (
                    <span className="inline-flex items-center gap-0.5 tabular">
                      <Clock className="h-3 w-3" />
                      {dish.etaMinutes}m
                    </span>
                  )}
                  {dish.jainFriendly && (
                    <span className="rounded bg-[var(--ok-bg)] px-1 text-[10px] font-medium text-[var(--ok-ink)]">
                      Jain
                    </span>
                  )}
                </div>

                {dish.allergens.length > 0 && (
                  <p className="mt-1 truncate text-[10px] text-[var(--ink-muted)]">
                    Contains: {dish.allergens.join(", ")}
                  </p>
                )}

                {err && (
                  <p className="mt-1.5 text-[10px] leading-snug text-[var(--danger-ink)]">{err}</p>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--ink)] tabular">
                  ₹{dish.price}
                </span>
                <button
                  type="button"
                  disabled={isAdding}
                  onClick={() => void handleAdd(dish.id)}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50"
                  style={{
                    borderColor: isAdded ? "var(--ok-ink)" : "var(--accent)",
                    backgroundColor: isAdded ? "var(--ok-bg)" : "var(--surface)",
                    color: isAdded ? "var(--ok-ink)" : "var(--accent)",
                  }}
                >
                  {isAdding ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : isAdded ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Plus className="h-3 w-3" />
                  )}
                  {isAdded ? "Added" : "Add"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
