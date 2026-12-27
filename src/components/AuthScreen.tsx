"use client";

import { useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  MotionConfig,
  useMotionValue,
  useSpring,
  useTransform,
} from "framer-motion";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flame,
  Loader2,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  UtensilsCrossed,
} from "lucide-react";
import { authClient } from "@/lib/auth/client";
import type { DietType, UserProfile } from "@/lib/client-types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;
const DIETS: DietType[] = ["veg", "jain", "eggetarian", "nonveg"];

interface CityShowcase {
  city: (typeof CITIES)[number];
  dishId: string;
  dish: string;
  restaurant: string;
  cuisine: string;
  price: number;
  prepMinutes: number;
  spice: number;
  jain: boolean;
  allergens: string[];
}

// Real verified rows from data/restaurants.json and data/dishes.json.
const CITY_SHOWCASES: CityShowcase[] = [
  {
    city: "Bengaluru",
    dishId: "D0003",
    dish: "Rava Upma",
    restaurant: "Chaat Hub 1",
    cuisine: "South Indian",
    price: 343,
    prepMinutes: 10,
    spice: 1,
    jain: true,
    allergens: ["gluten", "tree_nut"],
  },
  {
    city: "Mumbai",
    dishId: "D0027",
    dish: "Medu Vada",
    restaurant: "Dosa Express 2",
    cuisine: "South Indian",
    price: 341,
    prepMinutes: 25,
    spice: 1,
    jain: true,
    allergens: [],
  },
  {
    city: "Delhi",
    dishId: "D0051",
    dish: "Veg Manchurian",
    restaurant: "Royal Point 3",
    cuisine: "Chinese",
    price: 231,
    prepMinutes: 15,
    spice: 2,
    jain: false,
    allergens: ["gluten", "soy"],
  },
  {
    city: "Hyderabad",
    dishId: "D0079",
    dish: "Paneer Biryani",
    restaurant: "Royal Corner 4",
    cuisine: "Biryani",
    price: 286,
    prepMinutes: 10,
    spice: 4,
    jain: false,
    allergens: ["dairy", "tree_nut"],
  },
  {
    city: "Chennai",
    dishId: "D0128",
    dish: "Millet Khichdi",
    restaurant: "Sweet House 6",
    cuisine: "Healthy",
    price: 338,
    prepMinutes: 10,
    spice: 2,
    jain: true,
    allergens: [],
  },
  {
    city: "Pune",
    dishId: "D0104",
    dish: "Pav Bhaji",
    restaurant: "Tadka Junction 5",
    cuisine: "Street Food",
    price: 143,
    prepMinutes: 18,
    spice: 3,
    jain: false,
    allergens: ["gluten", "dairy"],
  },
];

type GuardrailDemo = "none" | "nuts" | "jain";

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
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");
  const [city, setCity] = useState<string>("Bengaluru");
  const [budget, setBudget] = useState("500");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [demoGuard, setDemoGuard] = useState<GuardrailDemo>("none");
  const heroRef = useRef<HTMLDivElement | null>(null);

  // Smooth pointer-driven parallax on the food photography hero.
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const springX = useSpring(mouseX, { stiffness: 120, damping: 24 });
  const springY = useSpring(mouseY, { stiffness: 120, damping: 24 });
  const imgX = useTransform(springX, [-0.5, 0.5], [14, -14]);
  const imgY = useTransform(springY, [-0.5, 0.5], [10, -10]);
  const cardX = useTransform(springX, [-0.5, 0.5], [-6, 6]);
  const cardY = useTransform(springY, [-0.5, 0.5], [-4, 4]);

  const activeShowcase =
    CITY_SHOWCASES.find((s) => s.city === city) ?? CITY_SHOWCASES[0];

  const demoBlockedReason: { code: string; label: string } | null = (() => {
    if (demoGuard === "nuts" && activeShowcase.allergens.includes("tree_nut")) {
      return { code: "ALLERGEN_CONFLICT", label: "Contains tree_nut (blocked by 'nuts')" };
    }
    if (demoGuard === "jain" && !activeShowcase.jain) {
      return { code: "DIET_VIOLATION", label: "Not Jain-friendly" };
    }
    return null;
  })();

  function handleHeroMove(e: React.MouseEvent<HTMLDivElement>) {
    const rect = heroRef.current?.getBoundingClientRect();
    if (!rect) return;
    mouseX.set((e.clientX - rect.left) / rect.width - 0.5);
    mouseY.set((e.clientY - rect.top) / rect.height - 0.5);
  }

  function handleHeroLeave() {
    mouseX.set(0);
    mouseY.set(0);
  }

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

      // Bridge verified Neon Auth session to Twiggy profile + scoped MCP bearer token.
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
    <MotionConfig reducedMotion="user">
      <main className="grid min-h-screen grid-cols-1 bg-[#121110] lg:grid-cols-12">
        {/* Left Food Editorial Hero Panel */}
        <section
          ref={heroRef}
          onMouseMove={handleHeroMove}
          onMouseLeave={handleHeroLeave}
          className="relative flex min-h-[290px] flex-col justify-between overflow-hidden bg-[#121110] p-6 text-white sm:p-8 lg:col-span-7 lg:min-h-screen lg:p-12"
        >
          {/* Parallax Food Hero Photo */}
          <motion.img
            src="/images/auth-hero.jpg"
            alt="Steaming saffron biryani, chili-red kadai paneer, crispy masala dosa with chutney and sambar, and flaky paratha on a charcoal stone table"
            style={{ x: imgX, y: imgY, scale: 1.08 }}
            initial={{ scale: 1.14, opacity: 0.7 }}
            animate={{ scale: 1.08, opacity: 1 }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right select-none"
          />

          {/* Grounded charcoal scrims for effortless text legibility */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(105deg, rgba(16,14,12,0.88) 0%, rgba(16,14,12,0.52) 48%, rgba(16,14,12,0.12) 100%)",
            }}
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(0deg, rgba(16,14,12,0.86) 0%, rgba(16,14,12,0.15) 45%, rgba(16,14,12,0.35) 100%)",
            }}
          />

          {/* Top bar */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent)] text-white shadow-sm">
                <UtensilsCrossed className="h-4 w-4" />
              </span>
              <span className="text-base font-semibold tracking-tight text-white">
                Twiggy Genie
              </span>
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" />
              <span>6 cities live</span>
            </div>
          </motion.div>

          {/* Interactive Dish Preview Card (desktop) */}
          <div className="relative z-10 my-8 hidden max-w-sm lg:block">
            <motion.div style={{ x: cardX, y: cardY }}>
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${activeShowcase.city}-${demoGuard}`}
                  initial={{ opacity: 0, y: 12, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, scale: 0.98 }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className="rounded-2xl border p-4 shadow-2xl backdrop-blur-md"
                  style={{
                    borderColor: demoBlockedReason
                      ? "rgba(248, 113, 113, 0.45)"
                      : "rgba(255, 255, 255, 0.16)",
                    backgroundColor: "rgba(20, 18, 16, 0.72)",
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] text-white/70">
                        <MapPin className="h-3 w-3 text-[var(--accent)]" />
                        <span>{activeShowcase.city}</span>
                        <span>·</span>
                        <span>{activeShowcase.restaurant}</span>
                      </div>
                      <p className="mt-1 text-base font-semibold text-white">
                        {activeShowcase.dish}
                      </p>
                      <div className="mt-1 flex items-center gap-3 text-xs text-white/75 tabular">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {activeShowcase.prepMinutes}m prep
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Flame
                            className="h-3 w-3"
                            style={{
                              color:
                                activeShowcase.spice >= 3 ? "#f97316" : "rgba(255,255,255,0.65)",
                            }}
                          />
                          Spice {activeShowcase.spice}/5
                        </span>
                        {activeShowcase.jain && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                            Jain
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="text-lg font-semibold text-white tabular">
                        ₹{activeShowcase.price}
                      </p>
                      <p className="text-[10px] text-white/55 tabular">
                        {activeShowcase.dishId}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-2.5 text-xs">
                    {demoBlockedReason ? (
                      <span className="inline-flex items-center gap-1.5 font-medium text-red-300">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {demoBlockedReason.code}: {demoBlockedReason.label}
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-medium text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>Allowed · Server guardrail passed</span>
                      </span>
                    )}
                  </div>
                </motion.div>
              </AnimatePresence>

              {/* Interactive Guardrail Demo Switch */}
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] text-white/60">Test guardrail:</span>
                {(
                  [
                    ["none", "Default"],
                    ["nuts", "No nuts"],
                    ["jain", "Jain only"],
                  ] as const
                ).map(([key, label]) => (
                  <motion.button
                    key={key}
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={() => setDemoGuard(key)}
                    className="rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors backdrop-blur-sm"
                    style={{
                      borderColor:
                        demoGuard === key ? "var(--accent)" : "rgba(255,255,255,0.2)",
                      backgroundColor:
                        demoGuard === key
                          ? "rgba(200, 67, 29, 0.85)"
                          : "rgba(0,0,0,0.35)",
                      color: "#ffffff",
                    }}
                  >
                    {label}
                  </motion.button>
                ))}
              </div>
            </motion.div>
          </div>

          {/* Bottom editorial copy + interactive city switcher */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 max-w-lg"
          >
            <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl lg:text-[2.75rem] lg:leading-[1.12]">
              Order what you crave. Safe by design.
            </h1>
            <p className="mt-3 hidden text-sm leading-relaxed text-white/75 sm:block">
              Chat or speak your order across 120 kitchens and 3,000 dishes. Diet,
              allergens, budgets, and separate multi-restaurant deliveries are
              checked in code on every step.
            </p>

            {/* City selector pills */}
            <div className="mt-5 flex flex-wrap gap-1.5">
              {CITIES.map((c) => {
                const active = city === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCity(c)}
                    className="relative rounded-full px-3 py-1 text-xs font-medium transition-colors"
                    style={{ color: active ? "#141210" : "rgba(255,255,255,0.82)" }}
                  >
                    {active && (
                      <motion.span
                        layoutId="hero-city-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-white"
                      />
                    )}
                    <span className="relative z-10">{c}</span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        </section>

        {/* Right Interactive Auth Surface */}
        <section className="relative flex flex-col justify-center bg-[var(--surface)] px-5 py-10 sm:px-10 lg:col-span-5 lg:px-12">
          {/* Top live progress bar while submitting */}
          <div className="absolute inset-x-0 top-0 h-1 overflow-hidden bg-transparent">
            <AnimatePresence>
              {loading && (
                <motion.div
                  initial={{ x: "-100%" }}
                  animate={{ x: "100%" }}
                  exit={{ opacity: 0 }}
                  transition={{
                    repeat: Infinity,
                    duration: 1.05,
                    ease: "easeInOut",
                  }}
                  className="h-full w-1/2 rounded-full bg-[var(--accent)]"
                />
              )}
            </AnimatePresence>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto w-full max-w-md"
          >
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
                {mode === "signup"
                  ? "Create your account"
                  : mode === "login"
                    ? "Welcome back"
                    : "Start a test session"}
              </h2>
              <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
                {mode === "signup"
                  ? "Sign up in seconds — you'll pick diet, city, and allergens next."
                  : mode === "login"
                    ? "Log in to continue your cart, orders, and chat with Genie."
                    : "Creates an isolated user via POST /api/eval/token for testing."}
              </p>
            </div>

            {/* Animated shared-element segmented tab bar */}
            <div className="mt-6 grid grid-cols-3 rounded-xl bg-[var(--surface-subtle)] p-1 text-xs font-medium">
              {(
                [
                  ["signup", "Sign up"],
                  ["login", "Log in"],
                  ["eval", "Test profile"],
                ] as const
              ).map(([key, label]) => {
                const active = mode === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setMode(key);
                      setError(null);
                    }}
                    className="relative rounded-lg px-2 py-2.5 transition-colors"
                    style={{
                      color: active ? "var(--ink)" : "var(--ink-muted)",
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="auth-tab-pill"
                        transition={{ type: "spring", stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-lg bg-[var(--surface)] shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{label}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={mode}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-4"
                >
                  {mode === "signup" && (
                    <div>
                      <label
                        htmlFor="auth-name"
                        className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
                      >
                        Full name
                      </label>
                      <input
                        id="auth-name"
                        required
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Aarav Sharma"
                        className="w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 py-2.5 text-sm text-[var(--ink)] transition-colors placeholder:text-[var(--ink-muted)]/70 hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none focus-visible:outline-none"
                      />
                    </div>
                  )}

                  {mode !== "eval" && (
                    <>
                      <div>
                        <label
                          htmlFor="auth-email"
                          className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
                        >
                          Email
                        </label>
                        <input
                          id="auth-email"
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 py-2.5 text-sm text-[var(--ink)] transition-colors placeholder:text-[var(--ink-muted)]/70 hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none focus-visible:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="auth-password"
                          className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
                        >
                          Password
                        </label>
                        <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--canvas)] transition-colors hover:border-[var(--border-strong)] focus-within:border-[var(--accent)] focus-within:bg-[var(--surface)]">
                          <input
                            id="auth-password"
                            type={showPassword ? "text" : "password"}
                            required
                            autoComplete={
                              mode === "signup" ? "new-password" : "current-password"
                            }
                            minLength={mode === "signup" ? 8 : 1}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder={
                              mode === "signup" ? "At least 8 characters" : "Your password"
                            }
                            className="flex-1 border-0 bg-transparent px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/70 focus:outline-none focus-visible:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            className="px-3 text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {mode === "eval" && (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="auth-diet"
                            className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
                          >
                            Diet
                          </label>
                          <select
                            id="auth-diet"
                            value={diet}
                            onChange={(e) => setDiet(e.target.value as DietType)}
                            className="w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3 py-2.5 text-sm capitalize text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none focus-visible:outline-none"
                          >
                            {DIETS.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor="auth-city"
                            className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
                          >
                            City
                          </label>
                          <select
                            id="auth-city"
                            value={city}
                            onChange={(e) => setCity(e.target.value)}
                            className="w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3 py-2.5 text-sm text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none focus-visible:outline-none"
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
                        <label
                          htmlFor="auth-budget"
                          className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
                        >
                          Default budget (₹)
                        </label>
                        <input
                          id="auth-budget"
                          type="number"
                          min={50}
                          step={1}
                          value={budget}
                          onChange={(e) => setBudget(e.target.value)}
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 py-2.5 text-sm text-[var(--ink)] tabular transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none focus-visible:outline-none"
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
                              <motion.button
                                key={a}
                                type="button"
                                whileTap={{ scale: 0.93 }}
                                onClick={() => toggleAllergen(a)}
                                className="rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
                                style={{
                                  borderColor: active ? "var(--accent)" : "var(--border)",
                                  backgroundColor: active
                                    ? "var(--accent-soft)"
                                    : "var(--surface)",
                                  color: active ? "var(--accent)" : "var(--ink-muted)",
                                }}
                              >
                                {a.replace("_", " ")}
                              </motion.button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}
                </motion.div>
              </AnimatePresence>

              <AnimatePresence>
                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: -4, height: 0 }}
                    animate={{ opacity: 1, y: 0, height: "auto" }}
                    exit={{ opacity: 0, y: -4, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div
                      className="flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs"
                      style={{
                        backgroundColor: "var(--danger-bg)",
                        color: "var(--danger-ink)",
                      }}
                    >
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{error}</span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <motion.button
                type="submit"
                disabled={loading}
                whileHover={loading ? undefined : { y: -1 }}
                whileTap={loading ? undefined : { scale: 0.985 }}
                transition={{ type: "spring", stiffness: 500, damping: 32 }}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Signing you in...</span>
                  </>
                ) : (
                  <>
                    <span>
                      {mode === "login"
                        ? "Log in"
                        : mode === "signup"
                          ? "Create account"
                          : "Start test session"}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </motion.button>
            </form>

            {/* Quiet trust footer */}
            <div className="mt-7 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-4 text-[11px] text-[var(--ink-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--ok-ink)]" />
                Neon Managed Auth
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                Server-enforced guardrails
              </span>
            </div>
          </motion.div>
        </section>
      </main>
    </MotionConfig>
  );
}
