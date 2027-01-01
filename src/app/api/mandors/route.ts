import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { branches, users } from "@/db/schema";
import { getSession, hashPassword } from "@/lib/auth";

const createMandorSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter.")
    .regex(/^[a-zA-Z0-9._-]+$/, "Username hanya boleh huruf, angka, titik, atau garis bawah."),
  password: z.string().min(1, "Password minimal 1 karakter."),
  fullName: z.string().trim().min(2, "Nama lengkap minimal 2 karakter."),
  branchId: z.coerce.number().int().positive("Cabang tugas wajib dipilih."),
  baseSalary: z.coerce.number().int().min(0),
  overtimeRate: z.coerce.number().int().min(0),
});

const updateMandorSchema = z.object({
  id: z.number().int().positive(),
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter.")
    .regex(/^[a-zA-Z0-9._-]+$/, "Username hanya boleh huruf, angka, titik, atau garis bawah.")
    .optional(),
  fullName: z.string().trim().min(2).optional(),
  branchId: z.coerce.number().int().positive().optional(),
  baseSalary: z.coerce.number().int().min(0).optional(),
  overtimeRate: z.coerce.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(1, "Password baru minimal 1 karakter.").optional(),
});

export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const list = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      branchId: users.branchId,
      branchName: branches.name,
      baseSalary: users.baseSalary,
      overtimeRate: users.overtimeRate,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(users)
    .leftJoin(branches, eq(users.branchId, branches.id))
    .where(and(eq(users.role, "MANDOR"), isNull(users.deletedAt)))
    .orderBy(asc(users.fullName));

  return NextResponse.json({ mandors: list });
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
  const parsed = createMandorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Data mandor tidak valid." },
      { status: 400 }
    );
  }

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, parsed.data.username))
    .limit(1);

  if (existing.length > 0) {
    return NextResponse.json(
      { error: "Username sudah digunakan. Pilih username lain." },
      { status: 409 }
    );
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const [created] = await db
    .insert(users)
    .values({
      username: parsed.data.username,
      passwordHash,
      fullName: parsed.data.fullName,
      role: "MANDOR",
      branchId: parsed.data.branchId,
      baseSalary: parsed.data.baseSalary,
      overtimeRate: parsed.data.overtimeRate,
      isActive: true,
    })
    .returning({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      branchId: users.branchId,
      baseSalary: users.baseSalary,
      overtimeRate: users.overtimeRate,
      isActive: users.isActive,
    });

  return NextResponse.json({ mandor: created }, { status: 201 });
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
  const parsed = updateMandorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Data mandor tidak valid." },
      { status: 400 }
    );
  }

  const updates: Partial<typeof users.$inferInsert> = {};
  if (parsed.data.username !== undefined) {
    const duplicate = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.username, parsed.data.username), ne(users.id, parsed.data.id)))
      .limit(1);
    if (duplicate.length > 0) {
      return NextResponse.json(
        { error: "Username sudah digunakan akun lain. Pilih username lain." },
        { status: 409 }
      );
    }
    updates.username = parsed.data.username;
  }
  if (parsed.data.fullName !== undefined) updates.fullName = parsed.data.fullName;
  if (parsed.data.branchId !== undefined) updates.branchId = parsed.data.branchId;
  if (parsed.data.baseSalary !== undefined) updates.baseSalary = parsed.data.baseSalary;
  if (parsed.data.overtimeRate !== undefined) updates.overtimeRate = parsed.data.overtimeRate;
  if (parsed.data.isActive !== undefined) updates.isActive = parsed.data.isActive;
  if (parsed.data.newPassword) {
    updates.passwordHash = await hashPassword(parsed.data.newPassword);
  }

  const [updated] = await db
    .update(users)
    .set(updates)
    .where(and(eq(users.id, parsed.data.id), eq(users.role, "MANDOR")))
    .returning({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      branchId: users.branchId,
      baseSalary: users.baseSalary,
      overtimeRate: users.overtimeRate,
      isActive: users.isActive,
    });

  if (!updated) {
    return NextResponse.json({ error: "Mandor tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ mandor: updated });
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
    return NextResponse.json({ error: "ID mandor tidak valid." }, { status: 400 });
  }

  const [existing] = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(and(eq(users.id, id), eq(users.role, "MANDOR"), isNull(users.deletedAt)))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Mandor tidak ditemukan." }, { status: 404 });
  }

  const archivedUsername = `${existing.username}__deleted_${existing.id}_${Date.now()}`;
  await db
    .update(users)
    .set({
      isActive: false,
      deletedAt: new Date(),
      username: archivedUsername,
    })
    .where(and(eq(users.id, existing.id), eq(users.role, "MANDOR")));

  return NextResponse.json({ ok: true, id: existing.id });
}
