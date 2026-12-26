import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { DomainError } from "@/domain/errors";

export type AppDatabase = NodePgDatabase<typeof schema>;

declare global {
  // eslint-disable-next-line no-var
  var __twiggyPgPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __twiggyDb: AppDatabase | undefined;
}

export function getPool(): Pool {
  if (globalThis.__twiggyPgPool) {
    return globalThis.__twiggyPgPool;
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new DomainError({
      code: "CONFIGURATION_ERROR",
      message: "DATABASE_URL is not configured.",
      safeNextStep: "Set DATABASE_URL to a valid Neon Postgres connection string in .env.",
    });
  }
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  });
  globalThis.__twiggyPgPool = pool;
  return pool;
}

export function getDb(): AppDatabase {
  if (globalThis.__twiggyDb) {
    return globalThis.__twiggyDb;
  }
  const db = drizzle(getPool(), { schema });
  globalThis.__twiggyDb = db;
  return db;
}

export async function closeDb(): Promise<void> {
  if (globalThis.__twiggyPgPool) {
    await globalThis.__twiggyPgPool.end();
    globalThis.__twiggyPgPool = undefined;
    globalThis.__twiggyDb = undefined;
  }
}
