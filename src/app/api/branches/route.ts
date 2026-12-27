import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attendances, branches, dailyReports, users } from "@/db/schema";
import { getSession } from "@/lib/auth";

const coordLatSchema = z
  .union([z.number().min(-90, "Latitude harus antara -90 dan 90.").max(90, "Latitude harus antara -90 dan 90."), z.null()])
  .optional();

const coordLngSchema = z
  .union([z.number().min(-180, "Longitude harus antara -180 dan 180.").max(180, "Longitude harus antara -180 dan 180."), z.null()])
  .optional();

const createBranchSchema = z.object({
  name: z.string().trim().min(2, "Nama cabang minimal 2 karakter."),
  address: z.string().trim().optional().default(""),
  latitude: coordLatSchema,
  longitude: coordLngSchema,
});

const updateBranchSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(2, "Nama cabang minimal 2 karakter.").optional(),
  address: z.string().trim().optional(),
  latitude: coordLatSchema,
  longitude: coordLngSchema,
  isActive: z.boolean().optional(),
});

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role === "MANDOR") {
    const [mandor] = await db
      .select({ isActive: users.isActive })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (!mandor || !mandor.isActive) {
      return NextResponse.json({ error: "Akun Mandor tidak aktif." }, { status: 403 });
    }
  }
  const list = await db.select().from(branches).orderBy(desc(branches.createdAt));
  return NextResponse.json({ branches: list });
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
  const parsed = createBranchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Data cabang tidak valid." },
      { status: 400 }
    );
  }

  const hasLat = parsed.data.latitude !== undefined && parsed.data.latitude !== null;
  const hasLng = parsed.data.longitude !== undefined && parsed.data.longitude !== null;
  if (hasLat !== hasLng) {
    return NextResponse.json(
      { error: "Isi Latitude dan Longitude keduanya, atau kosongkan keduanya." },
      { status: 400 }
    );
  }

  const [created] = await db
    .insert(branches)
    .values({
      name: parsed.data.name,
      address: parsed.data.address,
      latitude: hasLat ? parsed.data.latitude : null,
      longitude: hasLng ? parsed.data.longitude : null,
      isActive: true,
    })
    .returning();

  return NextResponse.json({ branch: created }, { status: 201 });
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
  const parsed = updateBranchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Data cabang tidak valid." },
      { status: 400 }
    );
  }

  const updates: Partial<typeof branches.$inferInsert> = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.address !== undefined) updates.address = parsed.data.address;
  if (parsed.data.isActive !== undefined) updates.isActive = parsed.data.isActive;

  if (parsed.data.latitude !== undefined || parsed.data.longitude !== undefined) {
    const hasLat = parsed.data.latitude !== undefined && parsed.data.latitude !== null;
    const hasLng = parsed.data.longitude !== undefined && parsed.data.longitude !== null;
    if (hasLat !== hasLng) {
      return NextResponse.json(
        { error: "Isi Latitude dan Longitude keduanya, atau kosongkan keduanya." },
        { status: 400 }
      );
    }
    updates.latitude = hasLat ? parsed.data.latitude : null;
    updates.longitude = hasLng ? parsed.data.longitude : null;
  }

  const [updated] = await db
    .update(branches)
    .set(updates)
    .where(eq(branches.id, parsed.data.id))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Cabang tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ branch: updated });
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
    return NextResponse.json({ error: "ID cabang tidak valid." }, { status: 400 });
  }

  const [usedAttendance, usedReport] = await Promise.all([
    db
      .select({ id: attendances.id })
      .from(attendances)
      .where(eq(attendances.branchId, id))
      .limit(1),
    db
      .select({ id: dailyReports.id })
      .from(dailyReports)
      .where(eq(dailyReports.branchId, id))
      .limit(1),
  ]);

  if (usedAttendance.length > 0 || usedReport.length > 0) {
    return NextResponse.json(
      {
        error:
          "Cabang tidak bisa dihapus karena sudah memiliki riwayat absensi atau laporan harian. Gunakan tombol Nonaktifkan agar riwayat tetap aman.",
      },
      { status: 409 }
    );
  }

  const [deleted] = await db
    .delete(branches)
    .where(eq(branches.id, id))
    .returning({ id: branches.id });

  if (!deleted) {
    return NextResponse.json({ error: "Cabang tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, id: deleted.id });
}
