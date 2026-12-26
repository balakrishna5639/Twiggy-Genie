export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  diet: DietType;
  allergens: string[];
  defaultBudgetRupees: number;
  city: string;
  addressText: string;
  lat: number;
  lng: number;
  isEvalUser: boolean;
}

export interface CartItem {
  dish_id: string;
  restaurant_id?: string;
  restaurant_name?: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
  rating: number;
}

export interface CartRestaurantGroup {
  id: string;
  name: string;
  city: string;
  cuisine?: string;
  open_hours?: string;
  is_open?: boolean;
  is_open_now?: boolean;
  eta_minutes: number;
  subtotal_rupees: number;
  items: CartItem[];
}

export interface CartState {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    open_hours: string;
    is_open: boolean;
    is_open_now: boolean;
  } | null;
  restaurants?: CartRestaurantGroup[];
  delivered_separately?: boolean;
  items: CartItem[];
  item_count: number;
  total_rupees: number;
  currency: "INR";
  eta_minutes: number | null;
  profile_budget_rupees: number;
  exceeds_profile_budget: boolean;
  requires_high_value_confirmation: boolean;
  delivery_address: string;
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
  };
  restaurants?: CartRestaurantGroup[];
  delivered_separately?: boolean;
  items: CartItem[];
  total_rupees: number;
  currency: "INR";
  eta_minutes: number;
  delivery_address: string;
  profile_budget_rupees: number;
  spoken_max_budget_rupees: number | null;
  exceeds_profile_budget: boolean;
  exceeds_spoken_budget: boolean;
  requires_high_value_confirmation: boolean;
  high_value_threshold_rupees: number;
  warnings: string[];
}

export interface OrderRecord {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  total_rupees: number;
  currency: "INR";
  eta_minutes: number;
  remaining_eta_minutes: number;
  delivery_address: string;
  placed_at: string;
  status_updated_at: string;
  cancelled_at: string | null;
  delivered_at: string | null;
  items: Array<{
    dish_id: string;
    name: string;
    veg_type: "veg" | "egg" | "nonveg";
    jain_friendly: boolean;
    allergens: string[];
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  events: Array<{
    status: OrderStatus;
    note: string;
    occurred_at: string;
  }>;
  delivered_separately?: boolean;
  related_order_ids?: string[];
}

export interface ToolTraceItem {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: "pending" | "ok" | "error";
  errorCode?: string;
  result?: unknown;
  durationMs?: number;
}

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolTraceItem[];
  preview?: OrderPreview;
  error?: string;
  meta?: {
    model: string;
    latencyMs: number;
    toolCalls: number;
  };
}
