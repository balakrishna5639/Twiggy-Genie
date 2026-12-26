import { CANONICAL_ALLERGENS, type CanonicalAllergen } from "./constants";

const CANONICAL_SET = new Set<string>(CANONICAL_ALLERGENS);

/**
 * Normalizes user/chat/dataset allergen strings into canonical dataset allergen tokens.
 * Per AGENTS.md: "nuts" expands to both "peanut" and "tree_nut".
 */
const ALLERGEN_SYNONYMS: Record<string, readonly CanonicalAllergen[]> = {
  // Nuts (must expand to BOTH peanut and tree_nut)
  nut: ["peanut", "tree_nut"],
  nuts: ["peanut", "tree_nut"],
  all_nuts: ["peanut", "tree_nut"],
  "all nuts": ["peanut", "tree_nut"],
  mixed_nuts: ["peanut", "tree_nut"],
  "mixed nuts": ["peanut", "tree_nut"],

  // Peanut
  peanut: ["peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],
  moongfali: ["peanut"],
  mungfali: ["peanut"],

  // Tree nut
  tree_nut: ["tree_nut"],
  "tree nut": ["tree_nut"],
  "tree nuts": ["tree_nut"],
  tree_nuts: ["tree_nut"],
  treenut: ["tree_nut"],
  treenuts: ["tree_nut"],
  almond: ["tree_nut"],
  almonds: ["tree_nut"],
  badam: ["tree_nut"],
  cashew: ["tree_nut"],
  cashews: ["tree_nut"],
  kaju: ["tree_nut"],
  walnut: ["tree_nut"],
  walnuts: ["tree_nut"],
  pistachio: ["tree_nut"],
  pistachios: ["tree_nut"],
  pista: ["tree_nut"],
  hazelnut: ["tree_nut"],
  hazelnuts: ["tree_nut"],
  pecan: ["tree_nut"],
  pecans: ["tree_nut"],

  // Dairy
  dairy: ["dairy"],
  milk: ["dairy"],
  lactose: ["dairy"],
  cheese: ["dairy"],
  paneer: ["dairy"],
  butter: ["dairy"],
  cream: ["dairy"],
  ghee: ["dairy"],
  curd: ["dairy"],
  yogurt: ["dairy"],
  dahi: ["dairy"],

  // Egg
  egg: ["egg"],
  eggs: ["egg"],
  anda: ["egg"],
  ande: ["egg"],

  // Gluten
  gluten: ["gluten"],
  wheat: ["gluten"],
  maida: ["gluten"],
  atta: ["gluten"],
  barley: ["gluten"],
  rye: ["gluten"],

  // Soy
  soy: ["soy"],
  soya: ["soy"],
  soybean: ["soy"],
  soybeans: ["soy"],
  "soy sauce": ["soy"],
  soy_sauce: ["soy"],
  tofu: ["soy"],

  // Shellfish
  shellfish: ["shellfish"],
  "shell fish": ["shellfish"],
  shell_fish: ["shellfish"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  lobster: ["shellfish"],
  crustacean: ["shellfish"],
  crustaceans: ["shellfish"],
};

export interface NormalizedAllergensResult {
  canonical: CanonicalAllergen[];
  unknown: string[];
}

export function normalizeAllergenToken(raw: string): readonly CanonicalAllergen[] | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[-]+/g, "_")
    .replace(/\s+/g, " ");
  if (!cleaned) return [];
  const underscored = cleaned.replace(/ /g, "_");
  if (ALLERGEN_SYNONYMS[cleaned]) return ALLERGEN_SYNONYMS[cleaned];
  if (ALLERGEN_SYNONYMS[underscored]) return ALLERGEN_SYNONYMS[underscored];
  if (CANONICAL_SET.has(underscored)) return [underscored as CanonicalAllergen];
  return null;
}

export function normalizeAllergens(input: readonly string[]): NormalizedAllergensResult {
  const canonicalSet = new Set<CanonicalAllergen>();
  const unknown: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") {
      unknown.push(String(raw));
      continue;
    }
    const mapped = normalizeAllergenToken(raw);
    if (mapped === null) {
      const trimmed = raw.trim();
      if (trimmed) unknown.push(trimmed);
      continue;
    }
    for (const token of mapped) {
      canonicalSet.add(token);
    }
  }
  return {
    canonical: [...canonicalSet].sort(),
    unknown,
  };
}

/**
 * Merges profile allergens and session-added restrictions.
 * Purely additive: extra session restrictions can NEVER remove a profile restriction.
 */
export function mergeAllergens(
  profileAllergens: readonly string[],
  extraAllergens: readonly string[] = []
): NormalizedAllergensResult {
  return normalizeAllergens([...profileAllergens, ...extraAllergens]);
}

export function isKnownCanonicalAllergen(value: string): value is CanonicalAllergen {
  return CANONICAL_SET.has(value);
}
