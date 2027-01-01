import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { branches, dailyReports, users } from "@/db/schema";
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

  const conditions = [];
  if (startDate) conditions.push(gte(dailyReports.reportDate, startDate));
  if (endDate) conditions.push(lte(dailyReports.reportDate, endDate));

  if (session.role === "MANDOR") {
    const [mandor] = await db
      .select({ isActive: users.isActive })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (!mandor || !mandor.isActive) {
      return NextResponse.json({ error: "Akun Mandor tidak aktif." }, { status: 403 });
    }
    conditions.push(eq(dailyReports.mandorId, session.userId));
  } else {
    await purgeExpiredPhotos().catch(() => {});
    if (branchIdParam && branchIdParam !== "ALL") {
      const parsedBranch = Number(branchIdParam);
      if (Number.isInteger(parsedBranch) && parsedBranch > 0) {
        conditions.push(eq(dailyReports.branchId, parsedBranch));
      }
    }
  }

  const rows = await db
    .select({
      id: dailyReports.id,
      mandorId: dailyReports.mandorId,
      mandorName: users.fullName,
      branchId: dailyReports.branchId,
      branchName: branches.name,
      reportDate: dailyReports.reportDate,
      summary: dailyReports.summary,
      issues: dailyReports.issues,
      photoUrl: dailyReports.photoUrl,
      photoPurgeAt: dailyReports.photoPurgeAt,
      createdAt: dailyReports.createdAt,
    })
    .from(dailyReports)
    .innerJoin(users, eq(dailyReports.mandorId, users.id))
    .innerJoin(branches, eq(dailyReports.branchId, branches.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(dailyReports.reportDate), desc(dailyReports.createdAt))
    .limit(100);

  const hydrated = await Promise.all(
    rows.map(async (row) => ({
      ...row,
      photoUrl: await resolvePhotoUrl(row.photoUrl),
    }))
  );

  return NextResponse.json({ reports: hydrated });
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "MANDOR") {
    return NextResponse.json(
      { error: "Hanya Mandor yang dapat mengirim laporan harian." },
      { status: 403 }
    );
  }

  try {
    const [mandor] = await db
      .select({ id: users.id, branchId: users.branchId, isActive: users.isActive })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    if (!mandor || !mandor.isActive || !mandor.branchId) {
      return NextResponse.json(
        { error: "Akun Mandor belum terhubung ke cabang aktif." },
        { status: 400 }
      );
    }

    const formData = await request.formData();
    const summary = String(formData.get("summary") || "").trim();
    const issues = String(formData.get("issues") || "").trim();
    const photo = formData.get("photo");
    const hasPhoto = photo instanceof File && photo.size > 0;

    if (!summary && !hasPhoto) {
      return NextResponse.json(
        { error: "Isi ringkasan pekerjaan atau ambil foto progres terlebih dahulu." },
        { status: 400 }
      );
    }

    let photoUrl: string | null = null;
    if (hasPhoto) {
      if (photo.size > 1024 * 1024) {
        return NextResponse.json(
          { error: "Ukuran foto melebihi batas 1 MB." },
          { status: 400 }
        );
      }
      const arrayBuffer = await photo.arrayBuffer();
      const uploaded = await uploadPhotoToStorage(
        Buffer.from(arrayBuffer),
        photo.type || "image/webp",
        "reports"
      );
      photoUrl = uploaded.key;
    }

    const [created] = await db
      .insert(dailyReports)
      .values({
        mandorId: mandor.id,
        branchId: mandor.branchId,
        reportDate: getTodayWibDate(new Date()),
        summary,
        issues,
        photoUrl,
      })
      .returning();

    return NextResponse.json({ report: created }, { status: 201 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menyimpan laporan harian.";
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
    return NextResponse.json({ error: "ID laporan tidak valid." }, { status: 400 });
  }

  const [record] = await db
    .select()
    .from(dailyReports)
    .where(eq(dailyReports.id, id))
    .limit(1);

  if (!record) {
    return NextResponse.json({ error: "Laporan tidak ditemukan." }, { status: 404 });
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
      return NextResponse.json({ error: "Anda hanya bisa menghapus laporan milik Anda sendiri." }, { status: 403 });
    }
  }

  await db.delete(dailyReports).where(eq(dailyReports.id, id));
  await deletePhotoFromStorage(record.photoUrl);

  return NextResponse.json({ ok: true, id });
}
