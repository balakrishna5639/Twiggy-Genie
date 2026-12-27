"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Check, Clock, Loader2, Plus, Search, ShieldAlert, Star } from "lucide-react";
import { SpiceDots } from "./InlineDishList";

interface BrowseRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  price_band: number;
  open_hours: string;
  is_open: boolean;
  is_open_now: boolean;
  open_status_reason: string;
  distance_km: number;
  min_eta_minutes: number;
  matching_dish_count: number;
}

interface BrowseDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
  compatible: boolean;
  block_reason_code?: string;
  block_reason?: string;
}

interface BrowsePanelProps {
  token: string;
  city: string;
  onQuickAdd: (dishId: string) => Promise<{ ok: boolean; error?: string }>;
}

const CUISINES = [
  "",
  "South Indian",
  "North Indian",
  "Chinese",
  "Biryani",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
];

function getCurrentIstLabel(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

export function BrowsePanel({ token, city, onQuickAdd }: BrowsePanelProps) {
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [openOnly, setOpenOnly] = useState(true);
  const [enforceHours, setEnforceHours] = useState<boolean | null>(null);
  const [istClock, setIstClock] = useState(getCurrentIstLabel);

  const [restaurants, setRestaurants] = useState<BrowseRestaurant[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selected, setSelected] = useState<BrowseRestaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<BrowseDish[]>([]);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => setIstClock(getCurrentIstLabel()), 30_000);
    return () => clearInterval(t);
  }, []);

  const loadRestaurants = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const sp = new URLSearchParams({
        city,
        open_only: String(openOnly),
        limit: "20",
      });
      if (query.trim()) sp.set("query", query.trim());
      if (cuisine) sp.set("cuisine", cuisine);
      if (maxPrice && Number(maxPrice) > 0) sp.set("max_price", String(Math.trunc(Number(maxPrice))));

      const res = await fetch(`/api/restaurants?${sp.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setListError(data?.error?.message ?? "Could not load restaurants.");
      } else {
        setRestaurants((data.restaurants ?? []) as BrowseRestaurant[]);
        setEnforceHours(Boolean(data.enforce_open_hours));
      }
    } catch {
      setListError("Network error while loading restaurants.");
    } finally {
      setLoadingList(false);
    }
  }, [token, city, query, cuisine, maxPrice, openOnly]);

  useEffect(() => {
    const timer = setTimeout(() => void loadRestaurants(), 200);
    return () => clearTimeout(timer);
  }, [loadRestaurants]);

  async function openRestaurant(r: BrowseRestaurant) {
    setSelected(r);
    setLoadingMenu(true);
    setMenuError(null);
    setAddError(null);
    try {
      const res = await fetch(`/api/restaurants/${encodeURIComponent(r.id)}/menu`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setMenuError(data?.error?.message ?? "Failed to load menu.");
      } else {
        setMenuDishes((data.dishes ?? []) as BrowseDish[]);
      }
    } catch {
      setMenuError("Network error while loading menu.");
    } finally {
      setLoadingMenu(false);
    }
  }

  async function handleAddDish(dishId: string) {
    setAddingId(dishId);
    setAddError(null);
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
        setAddError(res.error);
      }
    } finally {
      setAddingId(null);
    }
  }

  if (selected) {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                setAddError(null);
              }}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] hover:bg-[var(--surface-subtle)]"
              aria-label="Back to restaurants"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-[var(--ink)]">{selected.name}</h3>
              <p className="text-xs text-[var(--ink-muted)] tabular">
                {selected.cuisine} · {selected.open_hours} IST · {selected.distance_km} km
              </p>
            </div>
          </div>
          <span
            className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium"
            style={{
              backgroundColor: selected.is_open_now ? "var(--ok-bg)" : "var(--danger-bg)",
              color: selected.is_open_now ? "var(--ok-ink)" : "var(--danger-ink)",
            }}
          >
            {selected.is_open_now ? "Open" : selected.is_open ? "Outside hours" : "Closed"}
          </span>
        </div>

        {addError && (
          <div
            className="mx-4 mt-3 rounded-lg px-3 py-2 text-xs sm:mx-6"
            style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger-ink)" }}
          >
            {addError}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {loadingMenu ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-[var(--surface-subtle)]" />
              ))}
            </div>
          ) : menuError ? (
            <p className="text-xs text-[var(--danger-ink)]">{menuError}</p>
          ) : (
            <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
              {menuDishes.map((dish) => {
                const isAdding = addingId === dish.id;
                const isAdded = Boolean(addedIds[dish.id]);
                return (
                  <div
                    key={dish.id}
                    className={`flex items-start justify-between gap-3 px-4 py-3 ${
                      dish.compatible ? "" : "bg-[var(--canvas)] opacity-80"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              dish.veg_type === "veg"
                                ? "var(--ok-ink)"
                                : dish.veg_type === "egg"
                                  ? "#b57c00"
                                  : "var(--danger-ink)",
                          }}
                        />
                        <p className="truncate text-sm font-medium text-[var(--ink)]">{dish.name}</p>
                        {dish.jain_friendly && (
                          <span className="rounded bg-[var(--ok-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ok-ink)]">
                            Jain
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--ink-muted)] tabular">
                        <span>{dish.id}</span>
                        <SpiceDots level={dish.spice_level} />
                        <span className="inline-flex items-center gap-0.5">
                          <Clock className="h-3 w-3" />
                          {dish.eta_minutes} min
                        </span>
                        {dish.allergens.length > 0 && (
                          <span>Allergens: {dish.allergens.join(", ")}</span>
                        )}
                      </div>

                      {!dish.compatible && dish.block_reason_code && (
                        <div className="mt-1.5 inline-flex items-center gap-1 rounded bg-[var(--danger-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--danger-ink)]">
                          <ShieldAlert className="h-3 w-3 shrink-0" />
                          <span>{dish.block_reason_code}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className="text-sm font-semibold text-[var(--ink)] tabular">
                        ₹{dish.price}
                      </span>
                      <button
                        type="button"
                        disabled={!selected.is_open_now || !dish.compatible || isAdding}
                        onClick={() => void handleAddDish(dish.id)}
                        className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40"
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
                        {!dish.compatible ? "Blocked" : isAdded ? "Added" : "Add"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="space-y-2.5 border-b border-[var(--border)] px-4 py-3 sm:px-6">
        <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>Restaurants in {city}</span>
          <span className="tabular">
            {istClock} IST
            {enforceHours === false ? " · hours check off" : ""}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-[160px] flex-1 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--canvas)] px-2.5 py-1.5 focus-within:border-[var(--accent)]">
            <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dish or cuisine"
              className="w-full border-0 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus-visible:outline-none"
            />
          </div>

          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
          >
            {CUISINES.map((c) => (
              <option key={c || "all"} value={c}>
                {c || "All cuisines"}
              </option>
            ))}
          </select>

          <input
            type="number"
            min={50}
            placeholder="Max ₹"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            className="w-20 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular"
          />

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Open only
          </label>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        {loadingList ? (
          <div className="space-y-2.5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-18 animate-pulse rounded-xl bg-[var(--surface-subtle)]" />
            ))}
          </div>
        ) : listError ? (
          <p className="text-xs text-[var(--danger-ink)]">{listError}</p>
        ) : restaurants.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-[var(--ink)]">No matching restaurants</p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Try clearing a filter or unchecking Open only to inspect closed kitchens.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {restaurants.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => void openRestaurant(r)}
                className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 text-left transition-colors hover:border-[var(--accent)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--ink)]">{r.name}</p>
                    <p className="text-xs text-[var(--ink-muted)]">
                      {r.cuisine} · {r.open_hours}
                    </p>
                  </div>
                  <span
                    className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: r.is_open_now ? "var(--ok-bg)" : "var(--danger-bg)",
                      color: r.is_open_now ? "var(--ok-ink)" : "var(--danger-ink)",
                    }}
                  >
                    {r.is_open_now ? "Open" : r.is_open ? "Hours" : "Closed"}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between text-xs text-[var(--ink-muted)] tabular">
                  <span className="inline-flex items-center gap-1">
                    <Star className="h-3 w-3 text-[var(--accent)]" />
                    {r.rating}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {r.min_eta_minutes} min
                  </span>
                  <span>{r.matching_dish_count} safe dishes</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
