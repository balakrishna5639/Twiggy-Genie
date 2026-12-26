"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth/client";
import type { DietType, UserProfile } from "@/lib/client-types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];
const DIETS: DietType[] = ["veg", "jain", "eggetarian", "nonveg"];

interface AuthScreenProps {
  onAuthenticated: (
    token: string,
    user: UserProfile,
    options?: { needsOnboarding?: boolean }
  ) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "signup" | "eval">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");
  const [city, setCity] = useState("Bengaluru");
  const [budget, setBudget] = useState("500");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAllergen(item: string) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === "eval") {
        const res = await fetch("/api/eval/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            diet,
            allergens,
            city,
            budget: Math.max(50, Math.trunc(Number(budget) || 500)),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data?.error?.message ?? "Could not create session.");
          return;
        }
        const meRes = await fetch("/api/auth/me", {
          headers: { Authorization: `Bearer ${data.token}` },
        });
        const meData = await meRes.json();
        if (!meRes.ok) {
          setError("Session created but profile load failed.");
          return;
        }
        onAuthenticated(data.token as string, meData.user as UserProfile);
        return;
      }

      // Use Neon Managed Better Auth for browser email/password signup & login.
      if (mode === "signup") {
        const { data: authData, error: authErr } = await authClient.signUp.email({
          email: email.trim(),
          password,
          name: name.trim(),
        });
        if (authErr || !authData?.user) {
          setError(authErr?.message ?? "Email sign-up failed.");
          return;
        }
      } else {
        const { data: authData, error: authErr } = await authClient.signIn.email({
          email: email.trim(),
          password,
        });
        if (authErr || !authData?.user) {
          setError(authErr?.message ?? "Invalid email or password.");
          return;
        }
      }

      // Bridge the verified Neon Auth session to Twiggy profile + scoped MCP bearer token.
      // Diet, city/location, budget, and allergens are configured right after sign-up.
      const syncRes = await fetch("/api/auth/neon-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const syncData = await syncRes.json();
      if (!syncRes.ok) {
        setError(syncData?.error?.message ?? "Could not sync Twiggy profile.");
        return;
      }
      onAuthenticated(syncData.token as string, syncData.user as UserProfile, {
        needsOnboarding: mode === "signup",
      });
    } catch {
      setError("Network error. Check that the server is running.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--canvas)] px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
            Twiggy Genie
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-muted)]">
            Order food through MCP with diet, allergen, budget, and confirmation checks enforced
            on the server.
          </p>
        </div>

        <div className="mt-6 grid grid-cols-3 rounded-lg bg-[var(--surface-subtle)] p-1 text-xs font-medium">
          {(
            [
              ["signup", "Sign up"],
              ["login", "Log in"],
              ["eval", "Test profile"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setMode(key);
                setError(null);
              }}
              className="rounded-md px-2 py-2 transition-colors"
              style={{
                backgroundColor: mode === key ? "var(--surface)" : "transparent",
                color: mode === key ? "var(--ink)" : "var(--ink-muted)",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === "signup" && (
            <div>
              <label htmlFor="auth-name" className="mb-1 block text-xs font-medium text-[var(--ink)]">
                Name
              </label>
              <input
                id="auth-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>
          )}

          {mode !== "eval" && (
            <>
              <div>
                <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-[var(--ink)]">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
              <div>
                <label htmlFor="auth-password" className="mb-1 block text-xs font-medium text-[var(--ink)]">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === "signup" ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                  className="w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
            </>
          )}

          {mode === "eval" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="auth-diet" className="mb-1 block text-xs font-medium text-[var(--ink)]">
                    Diet
                  </label>
                  <select
                    id="auth-diet"
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as DietType)}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm capitalize text-[var(--ink)]"
                  >
                    {DIETS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="auth-city" className="mb-1 block text-xs font-medium text-[var(--ink)]">
                    City
                  </label>
                  <select
                    id="auth-city"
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
              </div>

              <div>
                <label htmlFor="auth-budget" className="mb-1 block text-xs font-medium text-[var(--ink)]">
                  Default budget (₹)
                </label>
                <input
                  id="auth-budget"
                  type="number"
                  min={50}
                  step={1}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--ink)] tabular"
                />
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-[var(--ink)]">
                  Allergens to block
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGENS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                        style={{
                          borderColor: active ? "var(--accent)" : "var(--border)",
                          backgroundColor: active ? "var(--accent-soft)" : "var(--surface)",
                          color: active ? "var(--accent)" : "var(--ink-muted)",
                        }}
                      >
                        {a.replace("_", " ")}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {error && (
            <div
              className="rounded-lg px-3 py-2 text-xs"
              style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger-ink)" }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {loading
              ? "Please wait..."
              : mode === "login"
                ? "Log in"
                : mode === "signup"
                  ? "Create account"
                  : "Start test session"}
          </button>
        </form>
      </div>
    </main>
  );
}
