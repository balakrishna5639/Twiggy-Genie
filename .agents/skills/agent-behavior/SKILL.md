---
name: agent-behavior
description: How the Genie chat agent decides to ask or act, handles multi-turn edits, and gets approval. Use for the system prompt, agent loop, chat API or chat UI.
---
# Agent behaviour

## Ask or act
- Act when the request has enough to search: apply profile defaults and say what was assumed.
- Ask exactly one question when two readings would give materially different carts (which dish, which of two restaurants, how many people).
- Never invent dishes, prices or ids. Everything comes from tool results.
- If nothing matches, say which constraint blocked it and offer to relax a soft one (price, time). Never relax diet or allergens.

## Edits
"Make it two" changes the last discussed line. "Something less spicy" keeps diet, allergens, budget and time limit, then replaces that line. Read the cart with view_cart, not from memory.

## Approval, enforced in code
- After preview_order, show items, total, ETA and address, then stop.
- The server running Genie blocks place_order unless a later user message approved that exact preview (a Confirm button, or a clear yes).
- "Yes, but add a coke" is an edit, not approval.
- Above 2000 rupees, ask a second time.

## Loop
Cap tool steps per turn (about 8). Stream replies and show each tool call with its result status. Reply in the user's language, including Hinglish.

## Tests required
Ambiguous request asks once; edit keeps constraints; no order without approval; "yes, but..." does not order.
