import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attendances, branches, employees, users } from "@/db/schema";
import { getSession } from "@/lib/auth";

const createEmployeeSchema = z.object({
  fullName: z.string().trim().min(2, "Nama karyawan minimal 2 karakter."),
  position: z.string().trim().min(1).default("Pekerja Lapangan"),
  branchId: z.coerce.number().int().positive("Cabang tugas wajib dipilih."),
  baseSalary: z.coerce.number().int().min(0),
  overtimeRate: z.coerce.number().int().min(0),
});

const updateEmployeeSchema = z.object({
  id: z.number().int().positive(),
  fullName: z.string().trim().min(2).optional(),
  position: z.string().trim().min(1).optional(),
  branchId: z.coerce.number().int().positive().optional(),
  baseSalary: z.coerce.number().int().min(0).optional(),
  overtimeRate: z.coerce.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const baseSelect = {
    id: employees.id,
    fullName: employees.fullName,
    position: employees.position,
    branchId: employees.branchId,
    branchName: branches.name,
    baseSalary: employees.baseSalary,
    overtimeRate: employees.overtimeRate,
    isActive: employees.isActive,
    createdAt: employees.createdAt,
  };

  if (session.role === "MANDOR") {
    const [mandor] = await db
      .select({ branchId: users.branchId, isActive: users.isActive })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    if (!mandor || !mandor.isActive) {
      return NextResponse.json({ error: "Akun Mandor tidak aktif." }, { status: 403 });
    }
    if (!mandor.branchId) {
      return NextResponse.json({ employees: [] });
    }

    const list = await db
      .select({
        id: employees.id,
        fullName: employees.fullName,
        position: employees.position,
        branchId: employees.branchId,
        branchName: branches.name,
      })
      .from(employees)
      .leftJoin(branches, eq(employees.branchId, branches.id))
      .where(
        and(eq(employees.isActive, true), eq(employees.branchId, mandor.branchId))
      )
      .orderBy(asc(employees.fullName));

    return NextResponse.json({ employees: list });
  }

  const activeOnly = request.nextUrl.searchParams.get("activeOnly") === "true";
  const list = activeOnly
    ? await db
        .select(baseSelect)
        .from(employees)
        .leftJoin(branches, eq(employees.branchId, branches.id))
        .where(eq(employees.isActive, true))
        .orderBy(asc(employees.fullName))
    : await db
        .select(baseSelect)
        .from(employees)
        .leftJoin(branches, eq(employees.branchId, branches.id))
        .orderBy(asc(employees.fullName));

  return NextResponse.json({ employees: list });
}

export async function POST(request: NextRequest) {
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
  const parsed = createEmployeeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Data karyawan tidak valid." },
      { status: 400 }
    );
  }

  const [created] = await db
    .insert(employees)
    .values({
      fullName: parsed.data.fullName,
      position: parsed.data.position,
      branchId: parsed.data.branchId,
      baseSalary: parsed.data.baseSalary,
      overtimeRate: parsed.data.overtimeRate,
      isActive: true,
    })
    .returning();

  return NextResponse.json({ employee: created }, { status: 201 });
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
  const parsed = updateEmployeeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Data karyawan tidak valid." },
      { status: 400 }
    );
  }

  const updates: Partial<typeof employees.$inferInsert> = {};
  if (parsed.data.fullName !== undefined) updates.fullName = parsed.data.fullName;
  if (parsed.data.position !== undefined) updates.position = parsed.data.position;
  if (parsed.data.branchId !== undefined) updates.branchId = parsed.data.branchId;
  if (parsed.data.baseSalary !== undefined) updates.baseSalary = parsed.data.baseSalary;
  if (parsed.data.overtimeRate !== undefined) updates.overtimeRate = parsed.data.overtimeRate;
  if (parsed.data.isActive !== undefined) updates.isActive = parsed.data.isActive;

  const [updated] = await db
    .update(employees)
    .set(updates)
    .where(eq(employees.id, parsed.data.id))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Karyawan tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ employee: updated });
}

export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const idParam = request.nextUrl.searchParams.get("id");
  let id = idParam ? Number(idParam) : NaN;
  if (!Number.isInteger(id) || id <= 0) {
    try {
      const body = await request.json();
      id = Number(body?.id);
    } catch {
      id = NaN;
    }
  }

  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "ID karyawan tidak valid." }, { status: 400 });
  }

  const used = await db
    .select({ id: attendances.id })
    .from(attendances)
    .where(eq(attendances.employeeId, id))
    .limit(1);

  if (used.length > 0) {
    return NextResponse.json(
      {
        error:
          "Karyawan tidak bisa dihapus karena sudah memiliki riwayat absensi. Gunakan tombol Arsipkan agar riwayat tetap aman.",
      },
      { status: 409 }
    );
  }

  const [deleted] = await db
    .delete(employees)
    .where(eq(employees.id, id))
    .returning({ id: employees.id });

  if (!deleted) {
    return NextResponse.json({ error: "Karyawan tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, id: deleted.id });
}
