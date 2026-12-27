import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import * as XLSX from "xlsx";
import { db } from "@/db";
import { attendances, branches, dailyReports, employees, users } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { formatWibTime, getMonthRangeWib } from "@/lib/utils";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function safeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const type = sp.get("type") || "employee_attendance";
  const format = sp.get("format") === "csv" ? "csv" : "xlsx";
  const defaultRange = getMonthRangeWib();
  const rawStart = sp.get("startDate") || defaultRange.start;
  const rawEnd = sp.get("endDate") || defaultRange.end;
  if (!DATE_RE.test(rawStart) || !DATE_RE.test(rawEnd)) {
    return NextResponse.json(
      { error: "Format tanggal harus YYYY-MM-DD." },
      { status: 400 }
    );
  }
  const startDate = rawStart;
  const endDate = rawEnd;
  const branchIdParam = sp.get("branchId");

  let sheetName = "Rekap";
  let filePrefix = "export";
  let sheetRows: Record<string, string | number>[] = [];

  if (type === "employee_attendance" || type === "mandor_attendance") {
    const subjectType = type === "employee_attendance" ? "EMPLOYEE" : "MANDOR";
    sheetName = subjectType === "EMPLOYEE" ? "Absensi Karyawan" : "Absensi Mandor";
    filePrefix = type;

    const conditions = [
      eq(attendances.subjectType, subjectType),
      gte(attendances.date, startDate),
      lte(attendances.date, endDate),
    ];

    if (branchIdParam && branchIdParam !== "ALL") {
      const bId = Number(branchIdParam);
      if (Number.isInteger(bId) && bId > 0) {
        conditions.push(eq(attendances.branchId, bId));
      }
    }

    const rows = await db
      .select({
        date: attendances.date,
        employeeName: employees.fullName,
        employeePosition: employees.position,
        mandorName: users.fullName,
        branchName: branches.name,
        checkInAt: attendances.checkInAt,
        checkOutAt: attendances.checkOutAt,
        overtimeHours: attendances.overtimeHours,
        notes: attendances.notes,
        photoUrl: attendances.photoUrl,
      })
      .from(attendances)
      .leftJoin(employees, eq(attendances.employeeId, employees.id))
      .innerJoin(users, eq(attendances.mandorId, users.id))
      .innerJoin(branches, eq(attendances.branchId, branches.id))
      .where(and(...conditions))
      .orderBy(desc(attendances.date), desc(attendances.createdAt));

    sheetRows = rows.map((r, idx) => ({
      No: idx + 1,
      Tanggal: r.date,
      Nama: safeCell(subjectType === "EMPLOYEE" ? r.employeeName || "-" : r.mandorName),
      Jabatan: safeCell(subjectType === "EMPLOYEE" ? r.employeePosition || "-" : "Mandor"),
      Cabang: safeCell(r.branchName),
      "Dicatat Oleh": safeCell(r.mandorName),
      "Jam Masuk (WIB)": formatWibTime(r.checkInAt),
      "Jam Pulang (WIB)": formatWibTime(r.checkOutAt),
      "Lembur (Jam)": r.overtimeHours,
      Catatan: safeCell(r.notes || "-"),
      "Kunci Foto": r.photoUrl.startsWith("data:") ? "(Inline)" : `uploads/${r.photoUrl}`,
    }));
  } else if (type === "daily_reports") {
    sheetName = "Laporan Harian";
    filePrefix = "laporan_harian";

    const conditions = [
      gte(dailyReports.reportDate, startDate),
      lte(dailyReports.reportDate, endDate),
    ];

    if (branchIdParam && branchIdParam !== "ALL") {
      const bId = Number(branchIdParam);
      if (Number.isInteger(bId) && bId > 0) {
        conditions.push(eq(dailyReports.branchId, bId));
      }
    }

    const rows = await db
      .select({
        reportDate: dailyReports.reportDate,
        branchName: branches.name,
        mandorName: users.fullName,
        summary: dailyReports.summary,
        issues: dailyReports.issues,
        photoUrl: dailyReports.photoUrl,
      })
      .from(dailyReports)
      .innerJoin(users, eq(dailyReports.mandorId, users.id))
      .innerJoin(branches, eq(dailyReports.branchId, branches.id))
      .where(and(...conditions))
      .orderBy(desc(dailyReports.reportDate), desc(dailyReports.createdAt));

    sheetRows = rows.map((r, idx) => ({
      No: idx + 1,
      Tanggal: r.reportDate,
      Cabang: safeCell(r.branchName),
      Mandor: safeCell(r.mandorName),
      "Ringkasan Pekerjaan": safeCell(r.summary),
      Kendala: safeCell(r.issues || "-"),
      "Kunci Foto": !r.photoUrl ? "-" : r.photoUrl.startsWith("data:") ? "(Inline)" : `uploads/${r.photoUrl}`,
    }));
  } else {
    return NextResponse.json({ error: "Tipe export tidak dikenal." }, { status: 400 });
  }

  if (sheetRows.length === 0) {
    sheetRows = [{ Info: "Tidak ada data pada rentang tanggal ini." }];
  }

  const worksheet = XLSX.utils.json_to_sheet(sheetRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

  const fileName = `${filePrefix}_${startDate}_sd_${endDate}.${format}`;

  if (format === "csv") {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  }

  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
}
