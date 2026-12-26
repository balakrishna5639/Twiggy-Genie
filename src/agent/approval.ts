/**
 * Pure approval classifier for Genie chat's server-side confirmation gate.
 *
 * Rules from agent-behavior skill:
 * - Only an explicit affirmative ("yes", "confirm", "place order", "go ahead", "haan")
 *   without hedging/edits counts as approval.
 * - "Yes, but add a coke" is an EDIT, never approval.
 * - Anything uncertain returns false so the agent asks again rather than placing an order.
 */
const EDIT_OR_CONDITION_RE =
  /\b(but|except|also|instead|change|swap|replace|remove|without|add|more|less|make\s+it|wait|hold|cancel|no|not|don't|dont|nah|nope|actually|maybe|later|extra|spicy|mild|cheaper)\b/i;

const CLEAR_AFFIRMATIVE_RE =
  /^(?:ok(?:ay)?|yes|yep|yeah|yup|confirm(?:ed)?|go ahead|place (?:the |my )?order|order (?:it|now)|proceed|approved?|haan|han|ha|ji|theek hai|thik hai|kar do|kardo|book it|send it)(?:[\s,.!]+(?:please|pls|plz|thanks|thank you|go ahead|confirm|order it|now|place it|place the order|kar do|kardo|bhai|yaar|ji))?[.!]*$/i;

export function isExplicitOrderApproval(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned || cleaned.length > 80) return false;
  if (cleaned.includes("?")) return false;
  if (EDIT_OR_CONDITION_RE.test(cleaned)) return false;
  return CLEAR_AFFIRMATIVE_RE.test(cleaned);
}

/**
 * Extracts explicit spoken rupee budget limits like "under 300", "below ₹350", "max 250",
 * "within 400", "300 ke andar". Returns null when none found.
 */
export function extractSpokenBudgetRupees(text: string): number | null {
  const patterns = [
    /\b(?:under|below|within|max|maximum|upto|up\s+to|at\s+most|budget(?:\s+of)?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})\b/i,
    /\b(?:₹|rs\.?|inr)\s*(\d{2,5})\s*(?:se\s*kam|ke\s*andar|max|or\s*less)?\b/i,
    /\b(\d{2,5})\s*(?:rupees?|rs\.?|₹)?\s*(?:ke\s*andar|se\s*kam)\b/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const value = Number(m[1]);
      if (Number.isInteger(value) && value >= 50 && value <= 50_000) {
        return value;
      }
    }
  }
  return null;
}

/**
 * Extracts additive spoken allergen restrictions from chat text (never removes profile allergens).
 * "nuts" is preserved as "nuts" so normalizeAllergens expands it to both peanut & tree_nut.
 */
export function extractSpokenAllergens(text: string): string[] {
  const found = new Set<string>();
  const lower = text.toLowerCase();

  const cues = [
    /(?:no|without|avoid|allergic to|allergy to|bina)\s+([a-z][a-z\s_,-]{1,40})/g,
    /([a-z_]+)[-\s]free\b/g,
  ];

  const knownWords = [
    "tree nuts",
    "tree_nut",
    "tree nut",
    "peanuts",
    "peanut",
    "groundnuts",
    "groundnut",
    "shellfish",
    "prawns",
    "prawn",
    "shrimp",
    "gluten",
    "wheat",
    "dairy",
    "lactose",
    "milk",
    "soya",
    "soy",
    "eggs",
    "egg",
    "nuts",
    "nut",
    "almond",
    "almonds",
    "cashew",
    "cashews",
  ];

  for (const re of cues) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(lower)) !== null) {
      const snippet = match[1];
      for (const word of knownWords) {
        const wordRe = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
        if (wordRe.test(snippet)) {
          // If snippet mentions "peanuts" don't also double-count "nut" — already handled cleanly
          found.add(word);
        }
      }
    }
  }

  // Keep "nuts" if user explicitly said "no nuts" (distinct from "peanuts")
  return [...found];
}
