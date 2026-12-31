import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { employeeDebts, employees, users } from "@/db/schema";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

const createDebtSchema = z.object({
  subjectType: z.enum(["EMPLOYEE", "MANDOR"]),
  subjectId: z.coerce.number().int().positive("Pilih karyawan atau mandor terlebih dahulu."),
  amount: z.coerce.number().int().positive("Jumlah bon/hutang harus lebih dari 0."),
  tenor: z.coerce
    .number()
    .int()
    .min(1, "Tenor minimal 1 kali gajian.")
    .max(52, "Tenor maksimal 52 kali gajian.")
    .default(1),
  notes: z.string().trim().max(250).optional().default(""),
});

const settleDebtSchema = z.object({
  id: z.coerce.number().int().positive("ID bon tidak valid."),
  mode: z.enum(["OUTSIDE_PAYROLL", "PAYROLL"]),
});

export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const [rows, allEmployees, allMandors] = await Promise.all([
    db
      .select()
      .from(employeeDebts)
      .orderBy(employeeDebts.status, desc(employeeDebts.createdAt)),
    db.select({ id: employees.id, fullName: employees.fullName, position: employees.position }).from(employees),
    db
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(eq(users.role, "MANDOR")),
  ]);

  const empMap = new Map(allEmployees.map((e) => [e.id, e]));
  const mandorMap = new Map(allMandors.map((m) => [m.id, m]));

  const debts = rows.map((r) => {
    if (r.subjectType === "MANDOR") {
      const m = mandorMap.get(r.subjectId);
      return {
        ...r,
        subjectName: m?.fullName || `Mandor #${r.subjectId}`,
        subjectRole: "Mandor",
      };
    }
    const e = empMap.get(r.subjectId);
    return {
      ...r,
      subjectName: e?.fullName || `Karyawan #${r.subjectId}`,
      subjectRole: e?.position || "Karyawan",
    };
  });

  return NextResponse.json({ debts });
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Hanya Admin yang dapat menambahkan bon/hutang." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = createDebtSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Data bon/hutang tidak valid." },
      { status: 400 }
    );
  }

  const { subjectType, subjectId, amount, tenor, notes } = parsed.data;

  if (subjectType === "EMPLOYEE") {
    const [emp] = await db
      .select({ id: employees.id })
      .from(employees)
      .where(eq(employees.id, subjectId))
      .limit(1);
    if (!emp) {
      return NextResponse.json({ error: "Karyawan tidak ditemukan." }, { status: 404 });
    }
  } else {
    const [m] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, subjectId), eq(users.role, "MANDOR")))
      .limit(1);
    if (!m) {
      return NextResponse.json({ error: "Mandor tidak ditemukan." }, { status: 404 });
    }
  }

  const [created] = await db
    .insert(employeeDebts)
    .values({
      subjectType,
      subjectId,
      amount,
      remainingAmount: amount,
      tenor,
      remainingTenor: tenor,
      notes,
      status: "OPEN",
      createdBy: session.userId,
    })
    .returning();

  return NextResponse.json({ debt: created }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "ID bon tidak valid." }, { status: 400 });
  }

  const [existing] = await db
    .select()
    .from(employeeDebts)
    .where(eq(employeeDebts.id, id))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Data bon tidak ditemukan." }, { status: 404 });
  }

  if (existing.status === "PAID" || existing.remainingAmount < existing.amount) {
    return NextResponse.json(
      { error: "Bon yang sudah dipotong pada payroll tidak dapat dihapus." },
      { status: 409 }
    );
  }

  await db.delete(employeeDebts).where(eq(employeeDebts.id, id));
  return NextResponse.json({ ok: true, id });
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

  const parsed = settleDebtSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Data pelunasan tidak valid." },
      { status: 400 }
    );
  }

  const { id, mode } = parsed.data;

  const [existing] = await db
    .select()
    .from(employeeDebts)
    .where(eq(employeeDebts.id, id))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Data bon tidak ditemukan." }, { status: 404 });
  }

  if (existing.status === "PAID" || existing.remainingAmount <= 0) {
    return NextResponse.json({ error: "Bon ini sudah berstatus lunas." }, { status: 409 });
  }

  if (mode === "OUTSIDE_PAYROLL") {
    const [updated] = await db
      .update(employeeDebts)
      .set({
        remainingAmount: 0,
        remainingTenor: 0,
        status: "PAID",
        paidAt: new Date(),
      })
      .where(eq(employeeDebts.id, id))
      .returning();

    return NextResponse.json({ debt: updated, mode });
  }

  const [updated] = await db
    .update(employeeDebts)
    .set({
      remainingTenor: 1,
    })
    .where(eq(employeeDebts.id, id))
    .returning();

  return NextResponse.json({ debt: updated, mode });
}
