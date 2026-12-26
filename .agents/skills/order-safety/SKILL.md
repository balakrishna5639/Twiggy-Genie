---
name: order-safety
description: Cart, confirmation id, order placement, cancellation, lifecycle and ETA rules. Use for preview_order, place_order, cancel_order, track_order, the order simulator or schema changes.
---
# Order safety

## Confirmation id
- preview_order stores: random id, user id, hash of cart lines, quantities, prices and address, total, expiry (5 minutes).
- place_order requires it and checks owner, expiry, unused and unchanged hash, then re-runs every guardrail.
- Consume it and create the order in one transaction, so two parallel calls make one order.
- Any cart edit invalidates it.

## Restaurants and lifecycle
- Closed restaurants cannot take orders: check at add and again at placement, in the restaurant's timezone, including hours past midnight.
- PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED. Only the simulator advances status; reject skips and reversals.
- Simulator must survive restarts: derive status from timestamps or persist jobs.
- Cancellation: the brief sets no cutoff. Allow only in PLACED or ACCEPTED and document it.

## ETA
prep time + travel time from distance (haversine) at a documented speed. One function, used by search and tracking.

## Isolation
Another user's cart or order returns "not found".

## Tests required
Expired, reused, foreign and stale ids; concurrent placement; closed restaurant; illegal transition; cross-user access.
