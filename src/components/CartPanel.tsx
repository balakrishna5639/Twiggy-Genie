"use client";

import { AlertTriangle, Clock, MapPin, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import type { CartItem, CartRestaurantGroup, CartState } from "@/lib/client-types";

interface CartPanelProps {
  cart: CartState | null;
  loading: boolean;
  mutating: boolean;
  pulseKey?: number;
  onUpdateQty: (dishId: string, nextQty: number) => void;
  onRemove: (dishId: string) => void;
  onClear: () => void;
  onPreview: () => void;
}

function CartItemRow({
  item,
  mutating,
  onUpdateQty,
  onRemove,
}: {
  item: CartItem;
  mutating: boolean;
  onUpdateQty: (dishId: string, nextQty: number) => void;
  onRemove: (dishId: string) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span
            className="inline-block h-2 w-2 shrink-0 rounded-full"
            style={{
              backgroundColor:
                item.veg_type === "veg"
                  ? "var(--ok-ink)"
                  : item.veg_type === "egg"
                    ? "#b57c00"
                    : "var(--danger-ink)",
            }}
            title={item.veg_type}
          />
          <p className="truncate text-sm font-medium text-[var(--ink)]">{item.name}</p>
        </div>
        <p className="mt-0.5 text-xs text-[var(--ink-muted)] tabular">
          {item.dish_id} · ₹{item.unit_price} each
          {item.jain_friendly ? " · Jain" : ""}
          {item.allergens.length > 0 ? ` · ${item.allergens.join(", ")}` : ""}
        </p>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="text-sm font-semibold text-[var(--ink)] tabular">₹{item.line_total}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={mutating}
            onClick={() =>
              item.quantity <= 1
                ? onRemove(item.dish_id)
                : onUpdateQty(item.dish_id, item.quantity - 1)
            }
            aria-label={`Decrease quantity of ${item.name}`}
            className="flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
          >
            {item.quantity <= 1 ? <Trash2 className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
          </button>
          <span className="w-5 text-center text-xs font-medium tabular">{item.quantity}</span>
          <button
            type="button"
            disabled={mutating}
            onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
            aria-label={`Increase quantity of ${item.name}`}
            className="flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function CartPanel({
  cart,
  loading,
  mutating,
  pulseKey = 0,
  onUpdateQty,
  onRemove,
  onClear,
  onPreview,
}: CartPanelProps) {
  if (loading && !cart) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="h-5 w-28 animate-pulse rounded bg-[var(--surface-subtle)]" />
        <div className="mt-4 space-y-3">
          <div className="h-12 animate-pulse rounded bg-[var(--surface-subtle)]" />
          <div className="h-12 animate-pulse rounded bg-[var(--surface-subtle)]" />
        </div>
      </div>
    );
  }

  const isEmpty = !cart || cart.items.length === 0;
  const groups: CartRestaurantGroup[] =
    cart && cart.restaurants && cart.restaurants.length > 0
      ? cart.restaurants
      : cart && cart.restaurant
        ? [
            {
              id: cart.restaurant.id,
              name: cart.restaurant.name,
              city: cart.restaurant.city,
              cuisine: cart.restaurant.cuisine,
              open_hours: cart.restaurant.open_hours,
              is_open: cart.restaurant.is_open,
              is_open_now: cart.restaurant.is_open_now,
              eta_minutes: cart.eta_minutes ?? 0,
              subtotal_rupees: cart.total_rupees,
              items: cart.items,
            },
          ]
        : [];

  const budgetPct =
    cart && cart.profile_budget_rupees > 0
      ? Math.min(100, Math.round((cart.total_rupees / cart.profile_budget_rupees) * 100))
      : 0;

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-sm font-semibold text-[var(--ink)]">Live cart</h2>
          {cart && cart.item_count > 0 && (
            <span
              key={pulseKey}
              className={`rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent)] tabular ${
                pulseKey > 0 ? "cart-pulse" : ""
              }`}
            >
              {cart.item_count}
            </span>
          )}
        </div>
        {!isEmpty && (
          <button
            type="button"
            disabled={mutating}
            onClick={onClear}
            className="text-xs text-[var(--ink-muted)] hover:text-[var(--danger-ink)] disabled:opacity-50"
          >
            Clear
          </button>
        )}
      </div>

      {isEmpty ? (
        <div className="px-4 py-8 text-center">
          <p className="text-sm font-medium text-[var(--ink)]">Your cart is empty</p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Ask Genie for a meal matching your diet and allergens to add items here.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {cart.delivered_separately && groups.length > 1 && (
            <div
              className="px-4 py-2 text-xs font-medium"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              Items from {groups.length} restaurants will be delivered separately.
            </div>
          )}

          {groups.map((group) => (
            <div key={group.id} className="divide-y divide-[var(--border)]">
              <div className="bg-[var(--canvas)] px-4 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--ink)]">{group.name}</p>
                    <p className="text-xs text-[var(--ink-muted)] tabular">
                      {group.cuisine ? `${group.cuisine} · ` : ""}
                      {group.eta_minutes} min ETA · ₹{group.subtotal_rupees}
                    </p>
                  </div>
                  {group.is_open_now !== undefined && (
                    <span
                      className="rounded-full px-2 py-0.5 text-xs font-medium"
                      style={{
                        backgroundColor: group.is_open_now ? "var(--ok-bg)" : "var(--danger-bg)",
                        color: group.is_open_now ? "var(--ok-ink)" : "var(--danger-ink)",
                      }}
                    >
                      {group.is_open_now ? "Open" : "Closed"}
                    </span>
                  )}
                </div>
              </div>
              {group.items.map((item) => (
                <CartItemRow
                  key={item.dish_id}
                  item={item}
                  mutating={mutating}
                  onUpdateQty={onUpdateQty}
                  onRemove={onRemove}
                />
              ))}
            </div>
          ))}

          <div className="space-y-3 px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-muted)]">
              {cart.eta_minutes !== null && (
                <span className="inline-flex items-center gap-1 tabular">
                  <Clock className="h-3.5 w-3.5" />
                  {cart.delivered_separately ? `Up to ${cart.eta_minutes} min` : `${cart.eta_minutes} min ETA`}
                </span>
              )}
              <span className="inline-flex items-center gap-1 truncate">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{cart.delivery_address}</span>
              </span>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-[var(--ink-muted)] tabular">
                <span>Profile budget ₹{cart.profile_budget_rupees}</span>
                <span>{budgetPct}%</span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${budgetPct}%`,
                    backgroundColor: cart.exceeds_profile_budget
                      ? "var(--warn-ink)"
                      : "var(--accent)",
                  }}
                />
              </div>
            </div>

            {cart.requires_high_value_confirmation && (
              <div
                className="flex items-start gap-2 rounded-lg px-2.5 py-2 text-xs"
                style={{ backgroundColor: "var(--warn-bg)", color: "var(--warn-ink)" }}
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>Orders above ₹2,000 require a second confirmation before placement.</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-sm font-medium text-[var(--ink-muted)]">Total</span>
              <span className="text-lg font-semibold text-[var(--ink)] tabular">
                ₹{cart.total_rupees}
              </span>
            </div>

            <button
              type="button"
              disabled={mutating}
              onClick={onPreview}
              className="w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              Preview order
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
