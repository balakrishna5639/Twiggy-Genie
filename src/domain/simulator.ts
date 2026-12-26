import {
  ORDER_FORWARD_FLOW,
  SIMULATOR_STAGE_SECONDS,
  type ActiveOrderStatus,
  type OrderStatus,
} from "./constants";
import { DomainError } from "./errors";

/**
 * Pure transition validator for order lifecycle:
 * PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
 * Plus cancellation only from PLACED or ACCEPTED.
 * Rejects skips and reversals.
 */
export function assertValidOrderTransition(
  fromStatus: OrderStatus,
  toStatus: OrderStatus
): void {
  if (toStatus === "CANCELLED") {
    if (fromStatus === "PLACED" || fromStatus === "ACCEPTED") {
      return;
    }
    throw new DomainError({
      code: "CANCEL_NOT_ALLOWED",
      message: `Orders in ${fromStatus} status cannot be cancelled. Cancellation is allowed only in PLACED or ACCEPTED.`,
      safeNextStep: "Track the order until delivery or contact support.",
      details: { current_status: fromStatus, requested_status: toStatus },
    });
  }

  if (fromStatus === "CANCELLED" || fromStatus === "DELIVERED") {
    throw new DomainError({
      code: "INVALID_STATUS_TRANSITION",
      message: `Cannot transition order from terminal status ${fromStatus} to ${toStatus}.`,
      safeNextStep: "No further transitions are permitted for terminal orders.",
      details: { current_status: fromStatus, requested_status: toStatus },
    });
  }

  const fromIdx = ORDER_FORWARD_FLOW.indexOf(fromStatus as ActiveOrderStatus);
  const toIdx = ORDER_FORWARD_FLOW.indexOf(toStatus as ActiveOrderStatus);

  if (toIdx !== fromIdx + 1) {
    throw new DomainError({
      code: "INVALID_STATUS_TRANSITION",
      message: `Illegal order transition from ${fromStatus} to ${toStatus}. Orders must advance one step at a time (${ORDER_FORWARD_FLOW.join(" -> ")}).`,
      safeNextStep: `Advance to ${ORDER_FORWARD_FLOW[fromIdx + 1] ?? "terminal state"}.`,
      details: { current_status: fromStatus, requested_status: toStatus },
    });
  }
}

/**
 * Pure timestamp-derived status calculator so the simulator survives restarts.
 * Returns the sequence of statuses that should have been reached by `now`.
 */
export function deriveSimulatedStatus(
  currentStatus: OrderStatus,
  placedAt: Date,
  now: Date = new Date()
): { targetStatus: OrderStatus; intermediateStatuses: ActiveOrderStatus[] } {
  if (currentStatus === "CANCELLED" || currentStatus === "DELIVERED") {
    return { targetStatus: currentStatus, intermediateStatuses: [] };
  }

  const elapsedSeconds = Math.max(0, (now.getTime() - placedAt.getTime()) / 1000);
  let target: ActiveOrderStatus = "PLACED";
  if (elapsedSeconds >= SIMULATOR_STAGE_SECONDS.DELIVERED) {
    target = "DELIVERED";
  } else if (elapsedSeconds >= SIMULATOR_STAGE_SECONDS.OUT_FOR_DELIVERY) {
    target = "OUT_FOR_DELIVERY";
  } else if (elapsedSeconds >= SIMULATOR_STAGE_SECONDS.PREPARING) {
    target = "PREPARING";
  } else if (elapsedSeconds >= SIMULATOR_STAGE_SECONDS.ACCEPTED) {
    target = "ACCEPTED";
  }

  const currentIdx = ORDER_FORWARD_FLOW.indexOf(currentStatus as ActiveOrderStatus);
  const targetIdx = ORDER_FORWARD_FLOW.indexOf(target);

  if (targetIdx <= currentIdx) {
    return { targetStatus: currentStatus, intermediateStatuses: [] };
  }

  const intermediateStatuses = ORDER_FORWARD_FLOW.slice(
    currentIdx + 1,
    targetIdx + 1
  ) as ActiveOrderStatus[];
  return { targetStatus: target, intermediateStatuses };
}

export function getStatusNote(status: OrderStatus): string {
  switch (status) {
    case "PLACED":
      return "Order placed and sent to the restaurant.";
    case "ACCEPTED":
      return "Restaurant accepted your order.";
    case "PREPARING":
      return "Kitchen is preparing your dishes.";
    case "OUT_FOR_DELIVERY":
      return "Rider picked up your order and is on the way.";
    case "DELIVERED":
      return "Order delivered. Enjoy your meal.";
    case "CANCELLED":
      return "Order cancelled by user.";
  }
}

export function remainingEtaMinutes(
  status: OrderStatus,
  totalEtaMinutes: number,
  placedAt: Date,
  now: Date = new Date()
): number {
  if (status === "DELIVERED" || status === "CANCELLED") return 0;
  const elapsedMinutes = Math.floor(Math.max(0, now.getTime() - placedAt.getTime()) / 60_000);
  return Math.max(1, totalEtaMinutes - elapsedMinutes);
}
