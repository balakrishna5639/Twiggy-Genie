import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  randomUUID,
} from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { authTokens, orderConfirmations, users } from "@/db/schema";
import { normalizeAllergens } from "./allergens";
import {
  DEFAULT_BUDGET_RUPEES,
  resolveCityDefaults,
  TOKEN_TTL_DAYS,
  type Diet,
} from "./constants";
import { DomainError } from "./errors";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  diet: Diet;
  allergens: string[];
  defaultBudgetRupees: number;
  city: string;
  addressText: string;
  lat: number;
  lng: number;
  isEvalUser: boolean;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexKey] = parts;
  const expected = Buffer.from(hexKey, "hex");
  const derived = scryptSync(password, salt, expected.length);
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(expected, derived);
}

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function generateRawToken(prefix: string): string {
  return `${prefix}_${randomBytes(32).toString("base64url")}`;
}

function toAuthUser(row: typeof users.$inferSelect): AuthenticatedUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    diet: row.diet,
    allergens: row.allergens,
    defaultBudgetRupees: row.defaultBudgetRupees,
    city: row.city,
    addressText: row.addressText,
    lat: row.lat,
    lng: row.lng,
    isEvalUser: row.isEvalUser,
  };
}

export async function issueToken(
  userId: string,
  kind: "session" | "bearer",
  db: AppDatabase = getDb()
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateRawToken(kind === "session" ? "tws" : "twb");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + TOKEN_TTL_DAYS * 86_400_000);
  await db.insert(authTokens).values({
    id: `tok_${randomUUID()}`,
    userId,
    tokenHash,
    kind,
    expiresAt,
  });
  return { token, expiresAt };
}

export async function signupUser(
  input: {
    email: string;
    password: string;
    name: string;
    diet: Diet;
    allergens: string[];
    city: string;
    address?: string;
    lat?: number;
    lng?: number;
    budget: number;
  },
  db: AppDatabase = getDb()
): Promise<{ user: AuthenticatedUser; token: string; expiresAt: string }> {
  const email = input.email.trim().toLowerCase();
  const normalizedAllergens = normalizeAllergens(input.allergens);
  if (normalizedAllergens.unknown.length > 0) {
    throw new DomainError({
      code: "UNKNOWN_ALLERGEN",
      message: `Unrecognised allergen(s): ${normalizedAllergens.unknown.join(", ")}.`,
      safeNextStep:
        "Use dairy, egg, gluten, peanut, shellfish, soy, tree_nut, or nuts.",
    });
  }

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing.length > 0) {
    throw new DomainError({
      code: "CONFLICT",
      message: "An account with this email already exists.",
      safeNextStep: "Log in with your existing password or use a different email.",
    });
  }

  const cityDefaults = resolveCityDefaults(input.city);
  const userId = `usr_${randomUUID()}`;
  const [created] = await db
    .insert(users)
    .values({
      id: userId,
      email,
      passwordHash: hashPassword(input.password),
      name: input.name.trim(),
      diet: input.diet,
      allergens: normalizedAllergens.canonical,
      defaultBudgetRupees: input.budget,
      city: cityDefaults.city,
      addressText: input.address?.trim() || cityDefaults.address,
      lat: input.lat ?? cityDefaults.lat,
      lng: input.lng ?? cityDefaults.lng,
      isEvalUser: false,
    })
    .returning();

  const { token, expiresAt } = await issueToken(created.id, "session", db);
  return { user: toAuthUser(created), token, expiresAt: expiresAt.toISOString() };
}

export async function loginUser(
  input: { email: string; password: string },
  db: AppDatabase = getDb()
): Promise<{ user: AuthenticatedUser; token: string; expiresAt: string }> {
  const email = input.email.trim().toLowerCase();
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (!row || !verifyPassword(input.password, row.passwordHash)) {
    throw new DomainError({
      code: "UNAUTHORIZED",
      message: "Invalid email or password.",
      safeNextStep: "Check your credentials and try again.",
    });
  }

  const { token, expiresAt } = await issueToken(row.id, "session", db);
  return { user: toAuthUser(row), token, expiresAt: expiresAt.toISOString() };
}

export async function revokeToken(
  rawToken: string,
  db: AppDatabase = getDb()
): Promise<void> {
  const tokenHash = hashToken(rawToken);
  await db
    .update(authTokens)
    .set({ revokedAt: new Date() })
    .where(eq(authTokens.tokenHash, tokenHash));
}

export async function createEvalUserAndToken(
  input: {
    diet: Diet;
    allergens: string[];
    city: string;
    budget?: number;
  },
  db: AppDatabase = getDb()
): Promise<{ token: string; user: AuthenticatedUser }> {
  const normalizedAllergens = normalizeAllergens(input.allergens);
  // Note: for eval profiles, keep unknown tokens verbatim so downstream guardrails fail closed
  // rather than silently dropping an unknown allergy restriction!
  const storedAllergens = [
    ...new Set([...normalizedAllergens.canonical, ...normalizedAllergens.unknown]),
  ].sort();

  const cityDefaults = resolveCityDefaults(input.city);
  const userId = `eval_${randomUUID()}`;
  const randomPassword = randomBytes(24).toString("base64url");

  const [created] = await db
    .insert(users)
    .values({
      id: userId,
      email: `${userId}@eval.twiggy.local`,
      passwordHash: hashPassword(randomPassword),
      name: `Eval User (${input.diet})`,
      diet: input.diet,
      allergens: storedAllergens,
      defaultBudgetRupees: input.budget ?? DEFAULT_BUDGET_RUPEES,
      city: cityDefaults.city,
      addressText: cityDefaults.address,
      lat: cityDefaults.lat,
      lng: cityDefaults.lng,
      isEvalUser: true,
    })
    .returning();

  const { token } = await issueToken(created.id, "bearer", db);
  return { token, user: toAuthUser(created) };
}

export async function resolveUserFromToken(
  rawToken: string | null | undefined,
  db: AppDatabase = getDb()
): Promise<AuthenticatedUser | null> {
  if (!rawToken || !rawToken.trim()) return null;
  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();

  const rows = await db
    .select({ user: users })
    .from(authTokens)
    .innerJoin(users, eq(authTokens.userId, users.id))
    .where(
      and(
        eq(authTokens.tokenHash, tokenHash),
        isNull(authTokens.revokedAt),
        gt(authTokens.expiresAt, now)
      )
    )
    .limit(1);

  if (rows.length === 0) return null;
  return toAuthUser(rows[0].user);
}

export async function requireUserFromToken(
  rawToken: string | null | undefined,
  db: AppDatabase = getDb()
): Promise<AuthenticatedUser> {
  const user = await resolveUserFromToken(rawToken, db);
  if (!user) {
    throw new DomainError({
      code: "UNAUTHORIZED",
      message: "Missing, expired, or invalid authentication token.",
      safeNextStep:
        "Provide a valid Bearer token from /api/eval/token or sign in to Twiggy.",
    });
  }
  return user;
}

export async function getUserById(
  userId: string,
  db: AppDatabase = getDb()
): Promise<AuthenticatedUser> {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) {
    throw new DomainError({
      code: "NOT_FOUND",
      message: "User not found.",
      safeNextStep: "Sign in again.",
    });
  }
  return toAuthUser(row);
}

export async function updateUserProfile(
  userId: string,
  patch: {
    name?: string;
    diet?: Diet;
    allergens?: string[];
    city?: string;
    address?: string;
    lat?: number;
    lng?: number;
    budget?: number;
  },
  db: AppDatabase = getDb()
): Promise<AuthenticatedUser> {
  const existing = await getUserById(userId, db);

  let nextAllergens = existing.allergens;
  if (patch.allergens !== undefined) {
    const normalized = normalizeAllergens(patch.allergens);
    if (normalized.unknown.length > 0) {
      throw new DomainError({
        code: "UNKNOWN_ALLERGEN",
        message: `Unrecognised allergen(s): ${normalized.unknown.join(", ")}.`,
        safeNextStep:
          "Use dairy, egg, gluten, peanut, shellfish, soy, tree_nut, or nuts.",
      });
    }
    nextAllergens = normalized.canonical;
  }

  let nextCity = existing.city;
  let nextAddress = existing.addressText;
  let nextLat = existing.lat;
  let nextLng = existing.lng;

  if (patch.city !== undefined && patch.city.trim().toLowerCase() !== existing.city.toLowerCase()) {
    const defaults = resolveCityDefaults(patch.city);
    nextCity = defaults.city;
    nextAddress = patch.address?.trim() || defaults.address;
    nextLat = patch.lat ?? defaults.lat;
    nextLng = patch.lng ?? defaults.lng;
  } else {
    if (patch.address !== undefined) nextAddress = patch.address.trim();
    if (patch.lat !== undefined) nextLat = patch.lat;
    if (patch.lng !== undefined) nextLng = patch.lng;
  }

  const [updated] = await db
    .update(users)
    .set({
      name: patch.name?.trim() ?? existing.name,
      diet: patch.diet ?? existing.diet,
      allergens: nextAllergens,
      defaultBudgetRupees: patch.budget ?? existing.defaultBudgetRupees,
      city: nextCity,
      addressText: nextAddress,
      lat: nextLat,
      lng: nextLng,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();

  // Invalidate any pending confirmations if profile diet, allergens, or address changed.
  const safetyChanged =
    updated.diet !== existing.diet ||
    updated.addressText !== existing.addressText ||
    updated.lat !== existing.lat ||
    updated.lng !== existing.lng ||
    JSON.stringify([...updated.allergens].sort()) !==
      JSON.stringify([...existing.allergens].sort());

  if (safetyChanged) {
    await db
      .update(orderConfirmations)
      .set({ invalidatedAt: new Date() })
      .where(
        and(
          eq(orderConfirmations.userId, userId),
          isNull(orderConfirmations.usedAt),
          isNull(orderConfirmations.invalidatedAt)
        )
      );
  }

  return toAuthUser(updated);
}

/**
 * Links an authenticated Neon Managed Better Auth identity to a Twiggy profile row
 * and issues a scoped SHA-256 hashed bearer token usable on /mcp and REST routes.
 */
export async function syncNeonAuthUser(
  neonUser: { id: string; email: string; name?: string | null },
  preferences?: {
    diet?: Diet;
    allergens?: string[];
    city?: string;
    budget?: number;
  },
  db: AppDatabase = getDb()
): Promise<{ user: AuthenticatedUser; token: string; expiresAt: string }> {
  const email = neonUser.email.trim().toLowerCase();
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  let profileRow: typeof users.$inferSelect;
  if (existing.length > 0) {
    profileRow = existing[0];
  } else {
    const cityDefaults = resolveCityDefaults(preferences?.city ?? "Bengaluru");
    const normalizedAllergens = normalizeAllergens(preferences?.allergens ?? []);
    if (normalizedAllergens.unknown.length > 0) {
      throw new DomainError({
        code: "UNKNOWN_ALLERGEN",
        message: `Unrecognised allergen(s): ${normalizedAllergens.unknown.join(", ")}.`,
        safeNextStep:
          "Use dairy, egg, gluten, peanut, shellfish, soy, tree_nut, or nuts.",
      });
    }
    const [created] = await db
      .insert(users)
      .values({
        id: `nauth_${neonUser.id}`,
        email,
        // Password verification is handled by Neon Managed Better Auth.
        passwordHash: hashPassword(randomBytes(32).toString("base64url")),
        name: (neonUser.name?.trim() || email.split("@")[0] || "Twiggy User").slice(0, 100),
        diet: preferences?.diet ?? "veg",
        allergens: normalizedAllergens.canonical,
        defaultBudgetRupees: preferences?.budget ?? DEFAULT_BUDGET_RUPEES,
        city: cityDefaults.city,
        addressText: cityDefaults.address,
        lat: cityDefaults.lat,
        lng: cityDefaults.lng,
        isEvalUser: false,
      })
      .returning();
    profileRow = created;
  }

  const { token, expiresAt } = await issueToken(profileRow.id, "session", db);
  return { user: toAuthUser(profileRow), token, expiresAt: expiresAt.toISOString() };
}
