"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, LogOut, Mic, MicOff, Plus, Send, SlidersHorizontal, Volume2, VolumeX } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { useVoice } from "@/lib/useVoice";
import { AuthScreen } from "./AuthScreen";
import { BrowsePanel } from "./BrowsePanel";
import { CartPanel } from "./CartPanel";
import { extractDishesFromToolCalls, InlineDishList } from "./InlineDishList";
import { OrderTracker } from "./OrderTracker";
import { PreviewCard } from "./PreviewCard";
import { ProfileDrawer } from "./ProfileDrawer";
import { RichText } from "./RichText";
import { ToolTraceGroup } from "./ToolTraceGroup";
import type {
  CartState,
  ChatMessageItem,
  OrderPreview,
  OrderRecord,
  ToolTraceItem,
  UserProfile,
} from "@/lib/client-types";

const TOKEN_STORAGE_KEY = "twiggy_genie_token";

const EMPTY_CART_CHIPS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Show me Jain-friendly options near me",
  "South Indian breakfast",
];

const ACTIVE_CART_CHIPS = [
  "Preview order",
  "Make it two",
  "View cart",
  "Swap for something less spicy",
];

export function GenieWorkspace() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);

  const [cart, setCart] = useState<CartState | null>(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [cartMutating, setCartMutating] = useState(false);
  const [cartPulseKey, setCartPulseKey] = useState(0);

  const [allOrders, setAllOrders] = useState<OrderRecord[]>([]);
  const [orderTab, setOrderTab] = useState<"active" | "past">("active");
  const [mainTab, setMainTab] = useState<"chat" | "browse">("chat");

  const [showProfile, setShowProfile] = useState(false);
  const [isOnboarding, setIsOnboarding] = useState(false);
  const [mobileTab, setMobileTab] = useState<"chat" | "cart">("chat");

  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [secondConfirmIds, setSecondConfirmIds] = useState<Record<string, boolean>>({});
  const [placedByConfirmId, setPlacedByConfirmId] = useState<Record<string, string[]>>({});
  const [confirmErrors, setConfirmErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const voice = useVoice({
    onTranscript: useCallback((transcript: string) => {
      setInput(transcript);
    }, []),
  });

  const bumpCartPulse = useCallback(() => {
    setCartPulseKey((k) => k + 1);
  }, []);

  const fetchCartAndOrders = useCallback(async (authToken: string) => {
    setCartLoading(true);
    try {
      const [cartRes, ordersRes] = await Promise.all([
        fetch("/api/cart", { headers: { Authorization: `Bearer ${authToken}` } }),
        fetch("/api/orders", { headers: { Authorization: `Bearer ${authToken}` } }),
      ]);
      if (cartRes.ok) {
        setCart((await cartRes.json()) as CartState);
      }
      if (ordersRes.ok) {
        const data = (await ordersRes.json()) as { orders: OrderRecord[] };
        setAllOrders(data.orders ?? []);
      }
    } finally {
      setCartLoading(false);
    }
  }, []);

  useEffect(() => {
    async function restoreSession() {
      const saved = window.localStorage.getItem(TOKEN_STORAGE_KEY);
      if (!saved) {
        setBooting(false);
        return;
      }
      try {
        const res = await fetch("/api/auth/me", {
          headers: { Authorization: `Bearer ${saved}` },
        });
        if (!res.ok) {
          window.localStorage.removeItem(TOKEN_STORAGE_KEY);
          setBooting(false);
          return;
        }
        const data = (await res.json()) as { user: UserProfile };
        setToken(saved);
        setUser(data.user);
        await fetchCartAndOrders(saved);
      } finally {
        setBooting(false);
      }
    }
    void restoreSession();
  }, [fetchCartAndOrders]);

  useEffect(() => {
    if (mainTab === "chat") {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, streaming, mainTab]);

  async function handleAuthenticated(
    newToken: string,
    profile: UserProfile,
    options?: { needsOnboarding?: boolean }
  ) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(profile);
    setMessages([]);
    setAllOrders([]);
    setPlacedByConfirmId({});
    setSecondConfirmIds({});
    setConfirmErrors({});
    setMainTab("chat");
    setOrderTab("active");
    if (options?.needsOnboarding) {
      setIsOnboarding(true);
      setShowProfile(true);
    }
    await fetchCartAndOrders(newToken);
  }

  async function handleLogout() {
    await authClient.signOut().catch(() => {});
    if (token) {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setCart(null);
    setAllOrders([]);
    setMessages([]);
  }

  const handleQuickAdd = useCallback(
    async (dishId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!token) return { ok: false, error: "Not signed in." };
      setBannerError(null);
      setCartMutating(true);
      try {
        const res = await fetch("/api/cart/items", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ dish_id: dishId, quantity: 1, mode: "add" }),
        });
        const data = await res.json();
        if (!res.ok) {
          const msg = data?.error?.message ?? "Could not add dish.";
          return { ok: false, error: msg };
        }
        setCart(data as CartState);
        bumpCartPulse();
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error while adding dish." };
      } finally {
        setCartMutating(false);
      }
    },
    [token, bumpCartPulse]
  );

  const handleReorder = useCallback(
    async (order: OrderRecord) => {
      if (!token) return;
      setBannerError(null);
      const blocked: string[] = [];
      for (const item of order.items) {
        const res = await fetch("/api/cart/items", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            dish_id: item.dish_id,
            quantity: item.quantity,
            mode: "add",
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          blocked.push(`${item.name}: ${data?.error?.code ?? "blocked"}`);
        } else {
          setCart(data as CartState);
          bumpCartPulse();
        }
      }
      if (blocked.length > 0) {
        setBannerError(`Some items could not be reordered — ${blocked.join("; ")}`);
      }
      setMobileTab("cart");
    },
    [token, bumpCartPulse]
  );

  async function sendMessage(textRaw?: string) {
    if (!token || streaming) return;
    const text = (textRaw ?? input).trim();
    if (!text) return;

    setMainTab("chat");
    setBannerError(null);
    voice.stopListening();
    setInput("");
    const userMsg: ChatMessageItem = {
      id: `m_u_${Date.now()}`,
      role: "user",
      content: text,
    };
    const assistantId = `m_a_${Date.now()}`;
    const assistantPlaceholder: ChatMessageItem = {
      id: assistantId,
      role: "assistant",
      content: "",
      toolCalls: [],
    };

    const history = [...messages, userMsg]
      .filter((m) => m.content.trim().length > 0)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setStreaming(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ messages: history }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => null);
        const msg = errData?.error?.message ?? `Request failed with status ${res.status}.`;
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, error: msg } : m))
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let fullReplyText = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          let ev: Record<string, unknown>;
          try {
            ev = JSON.parse(line) as Record<string, unknown>;
          } catch {
            continue;
          }

          if (ev.type === "text-delta" && typeof ev.text === "string") {
            fullReplyText += ev.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + ev.text } : m
              )
            );
          } else if (ev.type === "tool-call") {
            const trace: ToolTraceItem = {
              id: String(ev.id),
              toolName: String(ev.toolName),
              args: (ev.args as Record<string, unknown>) ?? {},
              status: "pending",
            };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, toolCalls: [...(m.toolCalls ?? []), trace] }
                  : m
              )
            );
          } else if (ev.type === "tool-result") {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const nextCalls = (m.toolCalls ?? []).map((tc) =>
                  tc.id === String(ev.id)
                    ? {
                        ...tc,
                        status: (ev.status as "ok" | "error") ?? "ok",
                        errorCode:
                          typeof ev.errorCode === "string" ? ev.errorCode : undefined,
                        result: ev.result,
                        durationMs:
                          typeof ev.durationMs === "number" ? ev.durationMs : undefined,
                      }
                    : tc
                );
                return { ...m, toolCalls: nextCalls };
              })
            );
          } else if (ev.type === "cart-updated" && ev.cart) {
            setCart(ev.cart as CartState);
            bumpCartPulse();
          } else if (ev.type === "preview" && ev.preview) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, preview: ev.preview as OrderPreview }
                  : m
              )
            );
          } else if (ev.type === "order-placed" && ev.order) {
            const placed = ev.order as OrderRecord;
            setAllOrders((prev) => [
              placed,
              ...prev.filter((o) => o.order_id !== placed.order_id),
            ]);
            setOrderTab("active");
            void fetchCartAndOrders(token);
          } else if (ev.type === "order-updated" && ev.order) {
            const updated = ev.order as OrderRecord;
            setAllOrders((prev) =>
              prev.map((o) => (o.order_id === updated.order_id ? updated : o))
            );
          } else if (ev.type === "error" && typeof ev.message === "string") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, error: ev.message as string } : m
              )
            );
          } else if (ev.type === "done") {
            if (fullReplyText.trim()) {
              voice.speak(fullReplyText);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      meta: {
                        model: String(ev.model ?? ""),
                        latencyMs: Number(ev.latencyMs ?? 0),
                        toolCalls: Number(ev.toolCalls ?? 0),
                      },
                    }
                  : m
              )
            );
          }
        }
      }
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, error: "Connection lost while streaming response." }
            : m
        )
      );
    } finally {
      setStreaming(false);
    }
  }

  async function handleUpdateQty(dishId: string, nextQty: number) {
    if (!token) return;
    setBannerError(null);
    setCartMutating(true);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ dish_id: dishId, quantity: nextQty, mode: "set" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerError(data?.error?.message ?? "Failed to update cart item.");
      } else {
        setCart(data as CartState);
        bumpCartPulse();
      }
    } finally {
      setCartMutating(false);
    }
  }

  async function handleRemoveItem(dishId: string) {
    if (!token) return;
    setBannerError(null);
    setCartMutating(true);
    try {
      const res = await fetch(`/api/cart/items/${encodeURIComponent(dishId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerError(data?.error?.message ?? "Failed to remove item.");
      } else {
        setCart(data as CartState);
      }
    } finally {
      setCartMutating(false);
    }
  }

  async function handleClearCart() {
    if (!token) return;
    setBannerError(null);
    setCartMutating(true);
    try {
      const res = await fetch("/api/cart", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setCart((await res.json()) as CartState);
      }
    } finally {
      setCartMutating(false);
    }
  }

  async function handleManualPreview() {
    if (!token) return;
    setBannerError(null);
    setCartMutating(true);
    try {
      const res = await fetch("/api/orders/preview", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerError(data?.error?.message ?? "Could not preview order.");
      } else {
        const preview = data as OrderPreview;
        setMessages((prev) => [
          ...prev,
          {
            id: `m_p_${Date.now()}`,
            role: "assistant",
            content:
              "Here is your server-verified order preview. Confirm below to place the order.",
            preview,
          },
        ]);
        setMainTab("chat");
        setMobileTab("chat");
      }
    } finally {
      setCartMutating(false);
    }
  }

  async function handleConfirmPreview(preview: OrderPreview) {
    if (!token) return;
    const id = preview.confirmation_id;
    setConfirmingId(id);
    setConfirmErrors((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    try {
      const needsSecond = Boolean(secondConfirmIds[id]);
      const res = await fetch("/api/chat/confirm", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmation_id: id,
          confirm_high_value: needsSecond,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setConfirmErrors((prev) => ({
          ...prev,
          [id]: data?.error?.message ?? "Order confirmation failed.",
        }));
        return;
      }
      if (data.status === "high_value_confirmation_required") {
        setSecondConfirmIds((prev) => ({ ...prev, [id]: true }));
        return;
      }
      if (data.status === "placed" && data.order) {
        const placed = data.order as OrderRecord;
        const orderIds =
          placed.related_order_ids && placed.related_order_ids.length > 0
            ? placed.related_order_ids
            : [placed.order_id];
        setPlacedByConfirmId((prev) => ({ ...prev, [id]: orderIds }));
        setAllOrders((prev) => [
          placed,
          ...prev.filter((o) => o.order_id !== placed.order_id),
        ]);
        setOrderTab("active");
        await fetchCartAndOrders(token);
      }
    } catch {
      setConfirmErrors((prev) => ({
        ...prev,
        [id]: "Network error while confirming order.",
      }));
    } finally {
      setConfirmingId(null);
    }
  }

  if (booting) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--canvas)]">
        <div className="flex items-center gap-2 text-sm text-[var(--ink-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading Twiggy Genie
        </div>
      </main>
    );
  }

  if (!token || !user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const activeOrders = allOrders.filter(
    (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
  );
  const pastOrders = allOrders.filter(
    (o) => o.status === "DELIVERED" || o.status === "CANCELLED"
  );
  const displayedOrders = orderTab === "active" ? activeOrders : pastOrders;
  const quickChips = cart && cart.item_count > 0 ? ACTIVE_CART_CHIPS : EMPTY_CART_CHIPS;

  return (
    <div className="flex min-h-screen flex-col bg-[var(--canvas)] lg:h-screen lg:overflow-hidden">
      {/* Header with interactive guardrail pills */}
      <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="shrink-0 text-base font-semibold tracking-tight text-[var(--ink)]">
            Twiggy Genie
          </span>

          <button
            type="button"
            onClick={() => setShowProfile(true)}
            className="hidden min-w-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--canvas)] px-2.5 py-1 text-xs text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] sm:inline-flex"
            title="Edit city, diet, budget, and blocked allergens"
          >
            <span className="truncate font-medium text-[var(--ink)]">{user.city}</span>
            <span>·</span>
            <span className="capitalize">{user.diet}</span>
            <span>·</span>
            <span className="tabular">₹{user.defaultBudgetRupees}</span>
            {user.allergens.slice(0, 2).map((a) => (
              <span
                key={a}
                className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]"
              >
                No {a.replace("_", " ")}
              </span>
            ))}
            {user.allergens.length > 2 && (
              <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] tabular">
                +{user.allergens.length - 2}
              </span>
            )}
            {user.allergens.length === 0 && (
              <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--ink-muted)]">
                <Plus className="h-2.5 w-2.5" />
                Allergen
              </span>
            )}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setShowProfile(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Profile</span>
            {user.allergens.length > 0 && (
              <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)] tabular sm:hidden">
                {user.allergens.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      {/* Mobile tab switcher */}
      <div className="grid shrink-0 grid-cols-2 border-b border-[var(--border)] bg-[var(--surface)] lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab("chat")}
          className="py-2.5 text-xs font-medium"
          style={{
            color: mobileTab === "chat" ? "var(--accent)" : "var(--ink-muted)",
            borderBottom:
              mobileTab === "chat" ? "2px solid var(--accent)" : "2px solid transparent",
          }}
        >
          {mainTab === "browse" ? "Browse" : "Chat"}
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("cart")}
          className="py-2.5 text-xs font-medium tabular"
          style={{
            color: mobileTab === "cart" ? "var(--accent)" : "var(--ink-muted)",
            borderBottom:
              mobileTab === "cart" ? "2px solid var(--accent)" : "2px solid transparent",
          }}
        >
          Cart {cart && cart.item_count > 0 ? `(${cart.item_count})` : ""}
        </button>
      </div>

      {/* Main split workspace: pinned scroll on desktop */}
      <div className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-5 px-4 py-4 lg:min-h-0 lg:grid-cols-12 lg:overflow-hidden lg:px-6">
        {/* Left main pane: Chat | Browse */}
        <section
          className={`flex min-h-[70vh] flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] lg:col-span-7 lg:h-full lg:min-h-0 lg:overflow-hidden xl:col-span-8 ${
            mobileTab === "chat" ? "flex" : "hidden lg:flex"
          }`}
        >
          {/* Chat | Browse switch */}
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border)] px-4 py-2 sm:px-6">
            <div className="inline-flex rounded-lg bg-[var(--surface-subtle)] p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => setMainTab("chat")}
                className="rounded-md px-3 py-1 transition-colors"
                style={{
                  backgroundColor: mainTab === "chat" ? "var(--surface)" : "transparent",
                  color: mainTab === "chat" ? "var(--ink)" : "var(--ink-muted)",
                }}
              >
                Chat
              </button>
              <button
                type="button"
                onClick={() => setMainTab("browse")}
                className="rounded-md px-3 py-1 transition-colors"
                style={{
                  backgroundColor: mainTab === "browse" ? "var(--surface)" : "transparent",
                  color: mainTab === "browse" ? "var(--ink)" : "var(--ink-muted)",
                }}
              >
                Browse
              </button>
            </div>
            <span className="hidden text-[11px] text-[var(--ink-muted)] sm:inline">
              Guardrails enforced on server
            </span>
          </div>

          {mainTab === "browse" ? (
            <div className="flex-1 min-h-0 overflow-hidden">
              <BrowsePanel token={token} city={user.city} onQuickAdd={handleQuickAdd} />
            </div>
          ) : (
            <>
              <div className="flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">
                {messages.length === 0 ? (
                  <div className="mx-auto flex h-full max-w-lg flex-col justify-center py-8">
                    <h2 className="text-xl font-semibold tracking-tight text-[var(--ink)]">
                      What would you like to eat in {user.city}?
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                      Active profile:{" "}
                      <span className="font-medium capitalize text-[var(--ink)]">{user.diet}</span>
                      {user.allergens.length > 0
                        ? `, blocking ${user.allergens.join(", ")}`
                        : ", no allergens set"}
                      , default budget ₹{user.defaultBudgetRupees}. Every MCP call is inspectable.
                    </p>
                    <div className="mt-5 flex flex-wrap gap-2">
                      {EMPTY_CART_CHIPS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendMessage(prompt)}
                          className="rounded-lg border border-[var(--border)] px-3.5 py-2 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
                        >
                          {prompt}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setMainTab("browse")}
                        className="rounded-lg border border-[var(--border-strong)] px-3.5 py-2 text-xs font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
                      >
                        Browse open restaurants
                      </button>
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const surfacedDishes =
                      msg.role === "assistant" && !msg.preview
                        ? extractDishesFromToolCalls(msg.toolCalls)
                        : [];

                    return (
                      <div
                        key={msg.id}
                        className={msg.role === "user" ? "flex justify-end" : "space-y-2.5"}
                      >
                        {msg.role === "user" ? (
                          <div className="max-w-[85%] rounded-2xl bg-[var(--ink)] px-4 py-2.5 text-sm leading-relaxed text-white">
                            {msg.content}
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {msg.toolCalls && msg.toolCalls.length > 0 && (
                              <ToolTraceGroup
                                toolCalls={msg.toolCalls}
                                streaming={streaming && msg.id === messages[messages.length - 1]?.id}
                              />
                            )}

                            {msg.content && (
                              <div className="max-w-[92%]">
                                <RichText content={msg.content} />
                              </div>
                            )}

                            {!msg.content &&
                              !msg.error &&
                              streaming &&
                              msg.id === messages[messages.length - 1]?.id && (
                                <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  Working through MCP tools...
                                </div>
                              )}

                            {surfacedDishes.length > 0 && (
                              <InlineDishList
                                dishes={surfacedDishes}
                                onQuickAdd={handleQuickAdd}
                              />
                            )}

                            {msg.preview && (
                              <div className="max-w-xl">
                                <PreviewCard
                                  preview={msg.preview}
                                  needsSecondConfirm={Boolean(
                                    secondConfirmIds[msg.preview.confirmation_id]
                                  )}
                                  confirming={confirmingId === msg.preview.confirmation_id}
                                  placedOrderIds={placedByConfirmId[msg.preview.confirmation_id]}
                                  error={confirmErrors[msg.preview.confirmation_id] ?? null}
                                  onConfirm={handleConfirmPreview}
                                />
                              </div>
                            )}

                            {msg.error && (
                              <div
                                className="rounded-lg px-3 py-2 text-xs"
                                style={{
                                  backgroundColor: "var(--danger-bg)",
                                  color: "var(--danger-ink)",
                                }}
                              >
                                {msg.error}
                              </div>
                            )}

                            {msg.meta && (
                              <p className="text-[11px] text-[var(--ink-muted)] tabular">
                                {msg.meta.latencyMs}ms · {msg.meta.model}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={scrollEndRef} />
              </div>

              {/* Contextual quick chips + pinned composer */}
              <div className="shrink-0 space-y-2 border-t border-[var(--border)] p-3 sm:p-4">
                {messages.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {quickChips.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={streaming}
                        onClick={() =>
                          chip === "Preview order"
                            ? void handleManualPreview()
                            : void sendMessage(chip)
                        }
                        className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-40"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                )}

                {voice.voiceError && (
                  <p className="text-xs text-[var(--danger-ink)]">{voice.voiceError}</p>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendMessage();
                  }}
                >
                  <div className="flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 focus-within:border-[var(--accent)]">
                    <input
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder={
                        voice.listening
                          ? "Listening (en-IN)..."
                          : "Ask Genie to find dishes, edit your cart, or check an order"
                      }
                      disabled={streaming}
                      className="flex-1 border-0 bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus-visible:outline-none"
                    />
                    {voice.sttSupported && (
                      <button
                        type="button"
                        disabled={streaming}
                        onClick={voice.toggleListening}
                        aria-label={voice.listening ? "Stop voice input" : "Start voice input"}
                        title={voice.listening ? "Stop listening" : "Speak your order (en-IN)"}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors disabled:opacity-40"
                        style={{
                          borderColor: voice.listening ? "var(--accent)" : "var(--border)",
                          backgroundColor: voice.listening ? "var(--accent-soft)" : "var(--surface)",
                          color: voice.listening ? "var(--accent)" : "var(--ink-muted)",
                        }}
                      >
                        {voice.listening ? (
                          <MicOff className="h-4 w-4" />
                        ) : (
                          <Mic className="h-4 w-4" />
                        )}
                      </button>
                    )}
                    {voice.ttsSupported && (
                      <button
                        type="button"
                        onClick={voice.toggleVoiceReply}
                        aria-label={
                          voice.voiceReplyEnabled
                            ? "Mute spoken replies"
                            : "Read replies aloud"
                        }
                        title={
                          voice.voiceReplyEnabled
                            ? "Spoken replies on"
                            : "Read Genie replies aloud"
                        }
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors"
                        style={{
                          borderColor: voice.voiceReplyEnabled ? "var(--accent)" : "var(--border)",
                          backgroundColor: voice.voiceReplyEnabled
                            ? "var(--accent-soft)"
                            : "var(--surface)",
                          color: voice.voiceReplyEnabled ? "var(--accent)" : "var(--ink-muted)",
                        }}
                      >
                        {voice.voiceReplyEnabled ? (
                          <Volume2 className="h-4 w-4" />
                        ) : (
                          <VolumeX className="h-4 w-4" />
                        )}
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={streaming || !input.trim()}
                      aria-label="Send message"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-40"
                    >
                      {streaming ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </form>
              </div>
            </>
          )}
        </section>

        {/* Right pinned pane: Live Cart + Active/Past Orders */}
        <aside
          className={`space-y-4 lg:col-span-5 lg:h-full lg:overflow-y-auto lg:pr-1 xl:col-span-4 ${
            mobileTab === "cart" ? "block" : "hidden lg:block"
          }`}
        >
          {bannerError && (
            <div
              className="rounded-lg border border-[#f1c4c4] px-3 py-2 text-xs"
              style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger-ink)" }}
            >
              {bannerError}
            </div>
          )}

          <CartPanel
            cart={cart}
            loading={cartLoading}
            mutating={cartMutating}
            pulseKey={cartPulseKey}
            onUpdateQty={handleUpdateQty}
            onRemove={handleRemoveItem}
            onClear={handleClearCart}
            onPreview={handleManualPreview}
          />

          {allOrders.length > 0 && token && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-xs font-semibold text-[var(--ink)]">Orders</h2>
                <div className="inline-flex rounded-lg bg-[var(--surface-subtle)] p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setOrderTab("active")}
                    className="rounded-md px-2.5 py-1 tabular"
                    style={{
                      backgroundColor: orderTab === "active" ? "var(--surface)" : "transparent",
                      color: orderTab === "active" ? "var(--ink)" : "var(--ink-muted)",
                    }}
                  >
                    Active ({activeOrders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderTab("past")}
                    className="rounded-md px-2.5 py-1 tabular"
                    style={{
                      backgroundColor: orderTab === "past" ? "var(--surface)" : "transparent",
                      color: orderTab === "past" ? "var(--ink)" : "var(--ink-muted)",
                    }}
                  >
                    Past ({pastOrders.length})
                  </button>
                </div>
              </div>

              {displayedOrders.length === 0 ? (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-5 text-center text-xs text-[var(--ink-muted)]">
                  {orderTab === "active" ? "No active orders right now." : "No past orders yet."}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {displayedOrders.slice(0, 5).map((order) => (
                    <OrderTracker
                      key={order.order_id}
                      order={order}
                      token={token}
                      onOrderChange={(updated) =>
                        setAllOrders((prev) =>
                          prev.map((o) => (o.order_id === updated.order_id ? updated : o))
                        )
                      }
                      onReorder={handleReorder}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {showProfile && user && token && (
        <ProfileDrawer
          user={user}
          token={token}
          onboarding={isOnboarding}
          onClose={() => {
            setShowProfile(false);
            setIsOnboarding(false);
          }}
          onUpdated={(updated) => {
            setUser(updated);
            setIsOnboarding(false);
            void fetchCartAndOrders(token);
          }}
        />
      )}
    </div>
  );
}
