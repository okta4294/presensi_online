import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { isObjectStorageConfigured } from "@/lib/storage";
import { getTodayWibDate, formatWibTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await db.execute(sql`SELECT 1 AS ok, NOW() AS db_time`);
    const now = new Date();
    return NextResponse.json({
      ok: true,
      database: "connected",
      objectStorageConfigured: isObjectStorageConfigured(),
      serverDateWib: getTodayWibDate(now),
      serverTimeWib: formatWibTime(now),
      rows: result.rows,
    });
  } catch {
    return NextResponse.json(
      { ok: false, database: "error", error: "Database unavailable" },
      { status: 500 }
    );
  }
}
