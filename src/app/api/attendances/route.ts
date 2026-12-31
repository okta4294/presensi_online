import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { attendances, branches, employees, users } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { purgeExpiredPhotos } from "@/lib/photo-purge";
import {
  deletePhotoFromStorage,
  resolvePhotoUrl,
  uploadPhotoToStorage,
} from "@/lib/storage";
import { getTodayWibDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const startDate = sp.get("startDate");
  const endDate = sp.get("endDate");
  const branchIdParam = sp.get("branchId");
  const subjectType = sp.get("subjectType");
  const search = (sp.get("search") || "").trim().toLowerCase();

  const conditions = [];
  if (startDate) conditions.push(gte(attendances.date, startDate));
  if (endDate) conditions.push(lte(attendances.date, endDate));
  if (subjectType === "EMPLOYEE" || subjectType === "MANDOR") {
    conditions.push(eq(attendances.subjectType, subjectType));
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
    conditions.push(eq(attendances.mandorId, session.userId));
  } else {
    await purgeExpiredPhotos().catch(() => {});
    if (branchIdParam && branchIdParam !== "ALL") {
      const parsedBranch = Number(branchIdParam);
      if (Number.isInteger(parsedBranch) && parsedBranch > 0) {
        conditions.push(eq(attendances.branchId, parsedBranch));
      }
    }
  }

  const rows = await db
    .select({
      id: attendances.id,
      subjectType: attendances.subjectType,
      employeeId: attendances.employeeId,
      employeeName: employees.fullName,
      employeePosition: employees.position,
      mandorId: attendances.mandorId,
      mandorName: users.fullName,
      branchId: attendances.branchId,
      branchName: branches.name,
      date: attendances.date,
      checkInAt: attendances.checkInAt,
      checkOutAt: attendances.checkOutAt,
      overtimeHours: attendances.overtimeHours,
      photoUrl: attendances.photoUrl,
      checkOutPhotoUrl: attendances.checkOutPhotoUrl,
      photoPurgeAt: attendances.photoPurgeAt,
      notes: attendances.notes,
      createdAt: attendances.createdAt,
    })
    .from(attendances)
    .leftJoin(employees, eq(attendances.employeeId, employees.id))
    .innerJoin(users, eq(attendances.mandorId, users.id))
    .innerJoin(branches, eq(attendances.branchId, branches.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(attendances.date), desc(attendances.createdAt))
    .limit(100);

  const filtered = search
    ? rows.filter((r) => {
        const name = (
          r.subjectType === "EMPLOYEE" ? r.employeeName : r.mandorName
        )?.toLowerCase();
        return (
          (name && name.includes(search)) ||
          r.branchName.toLowerCase().includes(search)
        );
      })
    : rows;

  const hydrated = await Promise.all(
    filtered.map(async (row) => ({
      ...row,
      photoUrl: row.photoUrl ? (await resolvePhotoUrl(row.photoUrl)) || row.photoUrl : "",
      checkOutPhotoUrl: await resolvePhotoUrl(row.checkOutPhotoUrl),
    }))
  );

  return NextResponse.json({ attendances: hydrated });
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "MANDOR") {
    return NextResponse.json(
      { error: "Hanya Mandor yang dapat mencatat absensi lapangan." },
      { status: 403 }
    );
  }

  try {
    // Ambil cabang aktif milik Mandor dari database (snapshot)
    const [mandor] = await db
      .select({
        id: users.id,
        branchId: users.branchId,
        isActive: users.isActive,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    if (!mandor || !mandor.isActive) {
      return NextResponse.json({ error: "Akun Mandor tidak aktif." }, { status: 403 });
    }
    if (!mandor.branchId) {
      return NextResponse.json(
        { error: "Akun Anda belum ditugaskan ke cabang aktif. Hubungi Admin." },
        { status: 400 }
      );
    }

    const formData = await request.formData();
    const subjectType = String(formData.get("subjectType") || "EMPLOYEE");
    const actionType = String(formData.get("actionType") || "CHECK_IN");
    const employeeIdRaw = formData.get("employeeId");
    const overtimeRaw = formData.get("overtimeHours");
    const notes = String(formData.get("notes") || "").trim();
    const photo = formData.get("photo");

    if (subjectType !== "EMPLOYEE" && subjectType !== "MANDOR") {
      return NextResponse.json({ error: "Tipe subjek absen tidak valid." }, { status: 400 });
    }
    if (actionType !== "CHECK_IN" && actionType !== "OVERTIME" && actionType !== "CHECK_OUT") {
      return NextResponse.json({ error: "Tipe aksi absen tidak valid." }, { status: 400 });
    }
    const isOvertime = actionType === "OVERTIME" || actionType === "CHECK_OUT";

    let employeeId: number | null = null;
    if (subjectType === "EMPLOYEE") {
      employeeId = Number(employeeIdRaw);
      if (!Number.isInteger(employeeId) || employeeId <= 0) {
        return NextResponse.json({ error: "Pilih karyawan terlebih dahulu." }, { status: 400 });
      }
      const [emp] = await db
        .select({ id: employees.id, branchId: employees.branchId, isActive: employees.isActive })
        .from(employees)
        .where(eq(employees.id, employeeId))
        .limit(1);
      if (!emp || !emp.isActive) {
        return NextResponse.json({ error: "Karyawan tidak ditemukan atau tidak aktif." }, { status: 404 });
      }
      if (emp.branchId !== mandor.branchId) {
        return NextResponse.json(
          { error: "Karyawan ini tidak terdaftar di cabang tugas Anda." },
          { status: 403 }
        );
      }
    }

    const rawOvertimeNumber = Number(overtimeRaw || 0);
    if (!Number.isFinite(rawOvertimeNumber) || rawOvertimeNumber < 0 || rawOvertimeNumber > 16) {
      return NextResponse.json(
        { error: "Jam lembur harus berupa angka antara 0 sampai 16 jam per hari." },
        { status: 400 }
      );
    }
    const overtimeHours = Math.round(rawOvertimeNumber * 10) / 10;
    if (isOvertime && overtimeHours <= 0) {
      return NextResponse.json(
        { error: "Masukkan jumlah jam lembur terlebih dahulu." },
        { status: 400 }
      );
    }

    if (!(photo instanceof File) || photo.size === 0) {
      return NextResponse.json({ error: "Foto absensi wajib diambil." }, { status: 400 });
    }
    if (photo.size > 1024 * 1024) {
      return NextResponse.json(
        { error: "Ukuran foto melebihi batas 1 MB." },
        { status: 400 }
      );
    }

    const now = new Date();
    const todayWib = getTodayWibDate(now);

    // Cari catatan absensi hari ini sebelum mengunggah foto agar tidak ada file yatim saat ditolak 409
    const existingConditions = [
      eq(attendances.date, todayWib),
      eq(attendances.subjectType, subjectType),
      subjectType === "EMPLOYEE" && employeeId
        ? eq(attendances.employeeId, employeeId)
        : eq(attendances.mandorId, mandor.id),
    ];

    const existingList = await db
      .select()
      .from(attendances)
      .where(and(...existingConditions))
      .orderBy(desc(attendances.createdAt))
      .limit(1);

    const existing = existingList[0];

    if (actionType === "CHECK_IN" && existing) {
      return NextResponse.json(
        {
          error:
            "Sudah absen masuk hari ini. Hapus data di Riwayat terlebih dahulu jika ada kesalahan.",
        },
        { status: 409 }
      );
    }

    if (isOvertime && existing?.checkOutAt) {
      return NextResponse.json(
        {
          error:
            "Sudah absen lembur hari ini. Hapus data di Riwayat terlebih dahulu jika ada kesalahan.",
        },
        { status: 409 }
      );
    }

    const arrayBuffer = await photo.arrayBuffer();
    const uploaded = await uploadPhotoToStorage(
      Buffer.from(arrayBuffer),
      photo.type || "image/webp",
      "attendance"
    );

    if (actionType === "CHECK_IN") {
      const [created] = await db
        .insert(attendances)
        .values({
          subjectType,
          employeeId,
          mandorId: mandor.id,
          branchId: mandor.branchId,
          date: todayWib,
          checkInAt: now,
          overtimeHours,
          photoUrl: uploaded.key,
          notes,
        })
        .returning();

      return NextResponse.json(
        { attendance: created, storage: uploaded.storage },
        { status: 201 }
      );
    }

    // OVERTIME (absen lembur)
    if (existing) {
      const [updated] = await db
        .update(attendances)
        .set({
          checkOutAt: now,
          checkOutPhotoUrl: uploaded.key,
          overtimeHours: overtimeHours > 0 ? overtimeHours : existing.overtimeHours,
          notes: notes || existing.notes,
        })
        .where(eq(attendances.id, existing.id))
        .returning();

      return NextResponse.json({
        attendance: updated,
        storage: uploaded.storage,
      });
    }

    // Jika belum sempat absen masuk tapi langsung absen lembur
    const [created] = await db
      .insert(attendances)
      .values({
        subjectType,
        employeeId,
        mandorId: mandor.id,
        branchId: mandor.branchId,
        date: todayWib,
        checkInAt: now,
        checkOutAt: now,
        overtimeHours,
        photoUrl: uploaded.key,
        checkOutPhotoUrl: uploaded.key,
        notes,
      })
      .returning();

    return NextResponse.json(
      { attendance: created, storage: uploaded.storage },
      { status: 201 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menyimpan absensi.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "ID absensi tidak valid." }, { status: 400 });
  }

  const [record] = await db
    .select()
    .from(attendances)
    .where(eq(attendances.id, id))
    .limit(1);

  if (!record) {
    return NextResponse.json({ error: "Data absensi tidak ditemukan." }, { status: 404 });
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
    if (record.mandorId !== session.userId) {
      return NextResponse.json({ error: "Anda hanya bisa menghapus absensi yang Anda catat." }, { status: 403 });
    }
    if (record.date !== getTodayWibDate(new Date())) {
      return NextResponse.json(
        { error: "Mandor hanya dapat menghapus absensi hari ini. Hubungi Admin untuk perubahan data lama." },
        { status: 403 }
      );
    }
  }

  await db.delete(attendances).where(eq(attendances.id, id));
  await Promise.all([
    deletePhotoFromStorage(record.photoUrl),
    deletePhotoFromStorage(record.checkOutPhotoUrl),
  ]);

  return NextResponse.json({ ok: true, id });
}
