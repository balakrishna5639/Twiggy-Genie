"use client";

import { useState } from "react";
import { X } from "lucide-react";
import type { DietType, UserProfile } from "@/lib/client-types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];
const DIETS: DietType[] = ["veg", "jain", "eggetarian", "nonveg"];

interface ProfileDrawerProps {
  user: UserProfile;
  token: string;
  onboarding?: boolean;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
}

export function ProfileDrawer({
  user,
  token,
  onboarding = false,
  onClose,
  onUpdated,
}: ProfileDrawerProps) {
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.addressText);
  const [budget, setBudget] = useState(String(user.defaultBudgetRupees));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAllergen(item: string) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsedBudget = Number(budget);
    if (!Number.isInteger(parsedBudget) || parsedBudget < 50) {
      setError("Budget must be a whole number of at least ₹50.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          diet,
          allergens,
          city,
          address: address.trim(),
          budget: parsedBudget,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to update profile.");
      } else {
        onUpdated(data.user as UserProfile);
        onClose();
      }
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/25">
      <div className="flex h-full w-full max-w-md flex-col bg-[var(--surface)] shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <h2 className="text-base font-semibold text-[var(--ink)]">
            {onboarding ? "Set up your preferences" : "Profile and guardrails"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile panel"
            className="rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
            Changes take effect immediately on search, cart, preview, and placement. Any pending
            order confirmation is invalidated when diet, allergens, or address change.
          </p>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[var(--ink)]">Diet</label>
            <div className="grid grid-cols-2 gap-2">
              {DIETS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDiet(d)}
                  className="rounded-lg border px-3 py-2 text-sm font-medium capitalize transition-colors"
                  style={{
                    borderColor: diet === d ? "var(--accent)" : "var(--border)",
                    backgroundColor: diet === d ? "var(--accent-soft)" : "var(--surface)",
                    color: diet === d ? "var(--accent)" : "var(--ink)",
                  }}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[var(--ink)]">
              Blocked allergens
            </label>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((a) => {
                const selected = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className="rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
                    style={{
                      borderColor: selected ? "var(--accent)" : "var(--border)",
                      backgroundColor: selected ? "var(--accent-soft)" : "var(--surface)",
                      color: selected ? "var(--accent)" : "var(--ink)",
                    }}
                  >
                    {a.replace("_", " ")}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--ink)]" htmlFor="profile-city">
                City
              </label>
              <select
                id="profile-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--ink)]" htmlFor="profile-budget">
                Default budget (₹)
              </label>
              <input
                id="profile-budget"
                type="number"
                min={50}
                step={1}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] tabular"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[var(--ink)]" htmlFor="profile-address">
              Delivery address
            </label>
            <textarea
              id="profile-address"
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
            />
          </div>

          {error && (
            <div
              className="rounded-lg px-3 py-2 text-xs"
              style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger-ink)" }}
            >
              {error}
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-lg border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--ink)]"
            >
              {onboarding ? "Skip for now" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {saving ? "Saving..." : onboarding ? "Save preferences" : "Save changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
