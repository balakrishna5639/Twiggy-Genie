"use client";

import { useEffect, useRef, useState } from "react";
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
  Eye,
  EyeOff,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  UtensilsCrossed,
} from "lucide-react";
import { authClient } from "@/lib/auth/client";
import type { DietType, UserProfile } from "@/lib/client-types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;
const DIETS: DietType[] = ["veg", "jain", "eggetarian", "nonveg"];

interface HeroStory {
  quote: string;
  caption: string;
  tag: string;
}

const HERO_STORIES: HeroStory[] = [
  {
    tag: "Guardrails",
    quote: "“Something spicy under ₹300, no nuts.”",
    caption: "Every allergen and diet rule is checked in server code before a dish hits your cart.",
  },
  {
    tag: "Multi-turn",
    quote: "“Make it two, and swap paneer for something milder.”",
    caption: "Edit naturally in English or Hinglish, by chat or voice.",
  },
  {
    tag: "Multi-kitchen",
    quote: "“Add dosa and bhel puri to the same order.”",
    caption: "Delivered separately from each kitchen under one verified checkout preview.",
  },
  {
    tag: "Confirmation",
    quote: "“Yes, place it.”",
    caption: "No order goes through without a server-issued confirmation ID and your approval.",
  },
];

const STORY_DURATION_MS = 4500;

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

  const [storyIndex, setStoryIndex] = useState(0);
  const [typedLength, setTypedLength] = useState(0);
  const [heroHovered, setHeroHovered] = useState(false);
  const heroRef = useRef<HTMLDivElement | null>(null);

  // Smooth pointer-driven parallax on the food photography hero.
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const springX = useSpring(mouseX, { stiffness: 100, damping: 26 });
  const springY = useSpring(mouseY, { stiffness: 100, damping: 26 });
  const imgX = useTransform(springX, [-0.5, 0.5], [14, -14]);
  const imgY = useTransform(springY, [-0.5, 0.5], [10, -10]);

  const activeStory = HERO_STORIES[storyIndex];

  useEffect(() => {
    if (heroHovered) return;
    const id = window.setInterval(() => {
      setStoryIndex((prev) => (prev + 1) % HERO_STORIES.length);
      setTypedLength(0);
    }, STORY_DURATION_MS);
    return () => window.clearInterval(id);
  }, [heroHovered]);

  // Smooth typewriter reveal for each auto-rotating Genie prompt.
  useEffect(() => {
    const target = activeStory.quote.length;
    if (typedLength >= target) return;
    const stepMs = Math.max(22, Math.min(38, Math.floor(1100 / target)));
    const id = window.setTimeout(() => {
      setTypedLength((prev) => Math.min(prev + 1, target));
    }, stepMs);
    return () => window.clearTimeout(id);
  }, [activeStory.quote, typedLength]);

  const typedQuote = activeStory.quote.slice(0, typedLength);

  function handleHeroMove(e: React.MouseEvent<HTMLDivElement>) {
    const rect = heroRef.current?.getBoundingClientRect();
    if (!rect) return;
    mouseX.set((e.clientX - rect.left) / rect.width - 0.5);
    mouseY.set((e.clientY - rect.top) / rect.height - 0.5);
  }

  function handleHeroEnter() {
    setHeroHovered(true);
  }

  function handleHeroLeave() {
    setHeroHovered(false);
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
      const syncData = await syncRes.json().catch(() => null);
      if (!syncRes.ok) {
        setError(syncData?.error?.message ?? "Could not sync Twiggy profile.");
        return;
      }
      onAuthenticated(syncData.token as string, syncData.user as UserProfile, {
        needsOnboarding: mode === "signup",
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof (err as { message?: unknown })?.message === "string"
            ? (err as { message: string }).message
            : "";
      if (!msg || /failed to fetch|networkerror|load failed/i.test(msg)) {
        setError("Network error. Please check your connection and try again.");
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <main className="grid min-h-screen grid-cols-1 bg-[#121110] lg:grid-cols-12">
        {/* Left Editorial Food Hero Panel: photo breathes clean, copy owns solid ground */}
        <section
          ref={heroRef}
          onMouseMove={handleHeroMove}
          onMouseEnter={handleHeroEnter}
          onMouseLeave={handleHeroLeave}
          className="relative flex flex-col justify-between gap-6 overflow-hidden bg-[#141210] p-6 text-white sm:p-8 lg:col-span-7 lg:min-h-screen lg:gap-7 lg:px-12 lg:py-9"
        >
          {/* Subtle warm ambient corner glow on dark charcoal canvas */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(55% 45% at 80% 15%, rgba(200,67,29,0.14) 0%, rgba(200,67,29,0) 70%), radial-gradient(45% 40% at 15% 88%, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0) 70%)",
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

            <div className="flex items-center gap-2 text-xs font-medium text-white/75">
              <motion.span
                animate={{ opacity: [1, 0.35, 1] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                className="h-1.5 w-1.5 rounded-full bg-[#4ade80]"
              />
              <span>6 cities live</span>
            </div>
          </motion.div>

          {/* Unobstructed Framed Food Photography */}
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex-1 overflow-hidden rounded-2xl border border-white/10 bg-[#1b1815] shadow-2xl min-h-[210px] sm:min-h-[260px] lg:min-h-[250px]"
          >
            <motion.div
              style={{ x: imgX, y: imgY }}
              className="pointer-events-none absolute -inset-4 select-none"
            >
              <motion.img
                src="/images/auth-hero.jpg"
                alt="Steaming saffron biryani, chili-red kadai paneer, crispy masala dosa with chutney and sambar, and flaky paratha on a charcoal stone table"
                animate={{ scale: [1.03, 1.07, 1.03] }}
                transition={{ duration: 22, repeat: Infinity, ease: "easeInOut" }}
                className="h-full w-full object-cover object-center"
              />
            </motion.div>
            {/* Delicate inner vignette to ground the frame */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "linear-gradient(180deg, rgba(16,14,12,0.08) 0%, rgba(16,14,12,0) 60%, rgba(16,14,12,0.28) 100%)",
              }}
            />
          </motion.div>

          {/* Crisp Editorial Copy on Solid Dark Ground (zero photo overlap) */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex flex-col gap-5"
          >
            <div className="flex flex-col gap-4">
              <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-[2.25rem] sm:leading-[1.1]">
                Order what you crave.{" "}
                <span className="text-white/60">Safe by design.</span>
              </h1>

              {/* Auto-typing Genie quote line (pauses on hover, zero buttons/cards) */}
              <div className="hidden border-l-2 border-[var(--accent)] pl-4 sm:block">
                <div className="min-h-[60px]">
                  <AnimatePresence mode="wait">
                    <motion.p
                      key={activeStory.tag}
                      initial={{ opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -3 }}
                      transition={{ duration: 0.22 }}
                      className="text-[10px] font-medium uppercase tracking-[0.14em] text-white/55"
                    >
                      {activeStory.tag}
                    </motion.p>
                  </AnimatePresence>

                  <p className="mt-1 min-h-[24px] text-[15px] font-medium leading-snug text-white">
                    <span>{typedQuote}</span>
                    <motion.span
                      aria-hidden="true"
                      animate={{ opacity: [1, 0, 1] }}
                      transition={{ duration: 0.85, repeat: Infinity, ease: "linear" }}
                      className="ml-0.5 inline-block h-[14px] w-[2px] translate-y-[2px] rounded-full bg-[var(--accent)]"
                    />
                  </p>

                  <AnimatePresence mode="wait">
                    <motion.p
                      key={storyIndex}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.3 }}
                      className="mt-1 text-xs leading-relaxed text-white/60"
                    >
                      {activeStory.caption}
                    </motion.p>
                  </AnimatePresence>
                </div>

                {/* Passive thin progress hairline */}
                <div className="mt-2.5 flex items-center gap-1.5" aria-hidden="true">
                  {HERO_STORIES.map((_, i) => {
                    const isActive = i === storyIndex;
                    const isPast = i < storyIndex;
                    return (
                      <div
                        key={i}
                        className="h-[2px] w-7 overflow-hidden rounded-full bg-white/15"
                      >
                        {isActive ? (
                          <motion.div
                            key={`${storyIndex}-${heroHovered ? "paused" : "run"}`}
                            initial={{ scaleX: heroHovered ? 1 : 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{
                              duration: heroHovered ? 0 : STORY_DURATION_MS / 1000,
                              ease: "linear",
                            }}
                            style={{ transformOrigin: "left" }}
                            className="h-full w-full bg-[var(--accent)]"
                          />
                        ) : (
                          <div
                            className="h-full w-full bg-white/65"
                            style={{ opacity: isPast ? 0.6 : 0 }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Minimal typographic stat strip */}
            <div className="grid grid-cols-3 gap-4 border-t border-white/10 pt-4 text-white/90">
              <div>
                <p className="text-lg font-semibold leading-none tabular">120</p>
                <p className="mt-1 text-[11px] text-white/55">kitchens</p>
              </div>
              <div>
                <p className="text-lg font-semibold leading-none tabular">3,000</p>
                <p className="mt-1 text-[11px] text-white/55">dishes</p>
              </div>
              <div>
                <p className="text-lg font-semibold leading-none tabular">6</p>
                <p className="mt-1 text-[11px] text-white/55">Indian cities</p>
              </div>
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
