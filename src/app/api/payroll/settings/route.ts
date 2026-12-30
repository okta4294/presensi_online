import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { payrollSettings } from "@/db/schema";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

const DEFAULT_PAYDAY_WEEKDAY = 4; // Kamis

const updateSettingsSchema = z.object({
  paydayWeekday: z.coerce.number().int().min(0).max(6),
});

export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const [row] = await db
    .select()
    .from(payrollSettings)
    .where(eq(payrollSettings.id, 1))
    .limit(1);

  return NextResponse.json({
    paydayWeekday: row ? row.paydayWeekday : DEFAULT_PAYDAY_WEEKDAY,
  });
}

export async function PATCH(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Hari gajian tidak valid (0=Minggu sampai 6=Sabtu)." },
      { status: 400 }
    );
  }

  const now = new Date();
  await db
    .insert(payrollSettings)
    .values({
      id: 1,
      paydayWeekday: parsed.data.paydayWeekday,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: payrollSettings.id,
      set: {
        paydayWeekday: parsed.data.paydayWeekday,
        updatedAt: now,
      },
    });

  return NextResponse.json({ paydayWeekday: parsed.data.paydayWeekday });
}
