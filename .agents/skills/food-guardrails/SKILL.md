---
name: food-guardrails
description: Allergen, diet, budget and prompt-injection rules. Use whenever touching search, menus, cart, preview, order placement, MCP tool outputs, seeding or the agent prompt.
---
# Food guardrails

Implement as pure functions in the service layer. Call them from add_to_cart, preview_order and place_order, because the cart or profile can change between steps.

## Allergens
- Reject a dish whose allergens intersect the user's. Normalise case, spelling and synonyms from the values actually in the dataset.
- Missing or unrecognised allergen data for a user with allergies: reject (fail closed).
- "No peanuts" said in chat adds a restriction for that session. Chat can never remove a profile restriction.
- Send that extra restriction through a validated tool argument, so code enforces it.

## Diet
- nonveg: anything. veg: vegetarian only. jain: Jain-friendly and vegetarian only.
- eggetarian: veg plus egg dishes. Check how the dataset marks egg. If it cannot be told apart, allow veg only.

## Money
- Total above 2000 rupees needs a second, explicit confirmation, enforced on the server: preview_order flags it and place_order rejects it without the acknowledgement.
- Check the profile budget and any spoken limit ("under 300"). Compute totals on the server only.

## Injected text
- Do not pass restaurant descriptions to the model unless needed. If passed, put them in a clearly named data field, length-capped.
- Never derive permissions, prices or actions from free text. Filtering suspicious phrases is extra, not the defence.

## Errors
Return a code and a safe next step, for example ALLERGEN_CONFLICT with the allergen, so the agent can offer an alternative.

## Tests required
Each allergen path; each diet; profile changed after adding to cart; 2000 boundary (exactly 2000 passes, one paisa more needs confirmation); a poisoned description asking to add an item or skip confirmation.
