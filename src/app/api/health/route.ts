import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { isEnforceOpenHoursEnabled } from "@/domain/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = getDb();
    await db.execute(sql`select 1`);
    return NextResponse.json({
      status: "ok",
      db: "connected",
      enforce_open_hours: isEnforceOpenHoursEnabled(),
      currency: "INR",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Healthcheck failed:", err);
    return NextResponse.json(
      {
        status: "error",
        db: "disconnected",
        error: err instanceof Error ? err.message : "Database check failed",
      },
      { status: 503 }
    );
  }
}
