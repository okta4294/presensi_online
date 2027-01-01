import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte } from "drizzle-orm";
import ExcelJS from "exceljs";
import sharp from "sharp";
import { db } from "@/db";
import {
  attendances,
  branches,
  dailyReports,
  employeeDebts,
  employees,
  payrollRecords,
  users,
} from "@/db/schema";
import { getSession } from "@/lib/auth";
import { computePhotoPurgeDate, purgeExpiredPhotos } from "@/lib/photo-purge";
import { fetchPhotoBuffer, resolvePhotoUrl } from "@/lib/storage";
import { formatWibTime, getMonthRangeWib } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PHOTO_MAX_W = 156;
const PHOTO_MAX_H = 118;
const PHOTO_ROW_HEIGHT = 102;
const PHOTO_CONCURRENCY = 6;

interface PreparedPhoto {
  base64: string;
  width: number;
  height: number;
}

interface ColumnSpec {
  header: string;
  key: string;
  width: number;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  numFmt?: string;
}

function estimateTextRowHeight(texts: { text: string; width: number }[], minHeight: number): number {
  let maxLines = 1;
  for (const item of texts) {
    const usableCols = Math.max(10, item.width - 3);
    let totalLines = 0;
    for (const part of item.text.split(/\r?\n/)) {
      totalLines += Math.max(1, Math.ceil(part.length / usableCols));
    }
    if (totalLines > maxLines) maxLines = totalLines;
  }
  return Math.max(minHeight, maxLines * 15 + 12);
}

function safeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsv(headers: string[], rows: (string | number)[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

async function prepareExcelPhoto(
  storedKeyOrUrl: string | null | undefined
): Promise<PreparedPhoto | null> {
  const raw = await fetchPhotoBuffer(storedKeyOrUrl);
  if (!raw || raw.byteLength === 0) return null;
  try {
    const { data, info } = await sharp(raw)
      .rotate()
      .resize(480, 360, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer({ resolveWithObject: true });

    const scale = Math.min(PHOTO_MAX_W / info.width, PHOTO_MAX_H / info.height, 1);
    return {
      base64: data.toString("base64"),
      width: Math.max(24, Math.round(info.width * scale)),
      height: Math.max(24, Math.round(info.height * scale)),
    };
  } catch {
    return null;
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => run())
  );
  return results;
}

function styleTableSheet(
  worksheet: ExcelJS.Worksheet,
  title: string,
  subtitle: string,
  columns: ColumnSpec[]
) {
  const colCount = columns.length;

  worksheet.columns = columns.map((c) => ({
    key: c.key,
    width: c.width,
  }));

  worksheet.views = [{ state: "frozen", ySplit: 4 }];
  worksheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: 4, column: colCount },
  };
  worksheet.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };

  // Row 1: Title
  worksheet.mergeCells(1, 1, 1, colCount);
  const titleRow = worksheet.getRow(1);
  titleRow.height = 28;
  const titleCell = titleRow.getCell(1);
  titleCell.value = title;
  titleCell.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  // Row 2: Subtitle / period info
  worksheet.mergeCells(2, 1, 2, colCount);
  const subRow = worksheet.getRow(2);
  subRow.height = 20;
  const subCell = subRow.getCell(1);
  subCell.value = subtitle;
  subCell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF334155" } };
  subCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
  subCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  // Row 3: Spacer
  worksheet.getRow(3).height = 8;

  // Row 4: Table headers
  const headerRow = worksheet.getRow(4);
  headerRow.height = 26;
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF0F172A" } },
      bottom: { style: "medium", color: { argb: "FF0F172A" } },
      left: { style: "thin", color: { argb: "FF334155" } },
      right: { style: "thin", color: { argb: "FF334155" } },
    };
  });
}

function styleDataRow(
  row: ExcelJS.Row,
  columns: ColumnSpec[],
  rowIndex: number,
  hasPhoto: boolean,
  estimatedHeight?: number
) {
  const isEven = rowIndex % 2 === 1;
  const baseHeight = hasPhoto ? PHOTO_ROW_HEIGHT : 26;
  row.height = Math.max(baseHeight, estimatedHeight ?? baseHeight);

  columns.forEach((col, idx) => {
    const cell = row.getCell(idx + 1);
    cell.font = { name: "Calibri", size: 10, color: { argb: "FF0F172A" } };
    cell.alignment = {
      vertical: col.valign ?? "middle",
      horizontal: col.align ?? "left",
      wrapText: true,
    };
    if (col.numFmt) {
      cell.numFmt = col.numFmt;
    }
    if (isEven) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
    }
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });
}

function addEmptyNoticeRow(worksheet: ExcelJS.Worksheet, colCount: number) {
  worksheet.mergeCells(5, 1, 5, colCount);
  const row = worksheet.getRow(5);
  row.height = 28;
  const cell = row.getCell(1);
  cell.value = "Tidak ada data pada rentang tanggal ini.";
  cell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF64748B" } };
  cell.alignment = { vertical: "middle", horizontal: "center" };
  cell.border = {
    top: { style: "thin", color: { argb: "FFCBD5E1" } },
    bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
    left: { style: "thin", color: { argb: "FFCBD5E1" } },
    right: { style: "thin", color: { argb: "FFCBD5E1" } },
  };
}

function embedPhotoInCell(
  workbook: ExcelJS.Workbook,
  worksheet: ExcelJS.Worksheet,
  photo: PreparedPhoto,
  colIndexZeroBased: number,
  excelRowNumber: number
) {
  const imageId = workbook.addImage({
    base64: photo.base64,
    extension: "jpeg",
  });
  worksheet.addImage(imageId, {
    tl: { col: colIndexZeroBased + 0.08, row: excelRowNumber - 1 + 0.06 },
    ext: { width: photo.width, height: photo.height },
    editAs: "oneCell",
  });
}

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  await purgeExpiredPhotos().catch(() => {});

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

  let branchLabel = "Semua Cabang";
  let parsedBranchId: number | null = null;
  if (branchIdParam && branchIdParam !== "ALL") {
    const bId = Number(branchIdParam);
    if (Number.isInteger(bId) && bId > 0) {
      parsedBranchId = bId;
      const [foundBranch] = await db
        .select({ name: branches.name })
        .from(branches)
        .where(eq(branches.id, bId))
        .limit(1);
      if (foundBranch) branchLabel = foundBranch.name;
    }
  }

  const filePrefix =
    type === "daily_reports" ? "laporan_harian" : type;
  const fileName = `${filePrefix}_${startDate}_sd_${endDate}.${format}`;

  if (type === "employee_attendance" || type === "mandor_attendance") {
    const subjectType = type === "employee_attendance" ? "EMPLOYEE" : "MANDOR";
    const sheetName = subjectType === "EMPLOYEE" ? "Absensi Karyawan" : "Absensi Mandor";
    const title =
      subjectType === "EMPLOYEE"
        ? "REKAP ABSENSI KARYAWAN"
        : "REKAP ABSENSI MANDOR";

    const conditions = [
      eq(attendances.subjectType, subjectType),
      gte(attendances.date, startDate),
      lte(attendances.date, endDate),
    ];
    if (parsedBranchId) {
      conditions.push(eq(attendances.branchId, parsedBranchId));
    }

    const rows = await db
      .select({
        id: attendances.id,
        date: attendances.date,
        employeeId: attendances.employeeId,
        mandorId: attendances.mandorId,
        employeeName: employees.fullName,
        employeePosition: employees.position,
        employeeBaseSalary: employees.baseSalary,
        employeeOvertimeRate: employees.overtimeRate,
        mandorName: users.fullName,
        mandorBaseSalary: users.baseSalary,
        mandorOvertimeRate: users.overtimeRate,
        branchName: branches.name,
        checkInAt: attendances.checkInAt,
        checkOutAt: attendances.checkOutAt,
        overtimeHours: attendances.overtimeHours,
        isHalfDay: attendances.isHalfDay,
        notes: attendances.notes,
        photoUrl: attendances.photoUrl,
        checkOutPhotoUrl: attendances.checkOutPhotoUrl,
        photoPurgeAt: attendances.photoPurgeAt,
      })
      .from(attendances)
      .leftJoin(employees, eq(attendances.employeeId, employees.id))
      .innerJoin(users, eq(attendances.mandorId, users.id))
      .innerJoin(branches, eq(attendances.branchId, branches.id))
      .where(and(...conditions))
      .orderBy(desc(attendances.date), desc(attendances.createdAt));

    if (format === "csv") {
      const resolvedLinks = await mapWithConcurrency(rows, PHOTO_CONCURRENCY, async (r) => ({
        inUrl: (await resolvePhotoUrl(r.photoUrl)) || "-",
        outUrl: (await resolvePhotoUrl(r.checkOutPhotoUrl)) || "-",
      }));
      const headers = [
        "No",
        "Tanggal",
        "Nama",
        "Role / Jabatan",
        "Cabang",
        "Dicatat Oleh",
        "Jam Masuk (WIB)",
        "Jam Lembur (WIB)",
        "Durasi Lembur (Jam)",
        "Gaji Harian (Rp)",
        "Bayaran Lembur (Rp)",
        "Total Hari Ini (Rp)",
        "Catatan",
        "Foto Masuk",
        "Foto Lembur",
      ];
      const csvRows = rows.map((r, idx) => {
        const baseRate =
          subjectType === "EMPLOYEE" ? r.employeeBaseSalary || 0 : r.mandorBaseSalary || 0;
        const otRate =
          subjectType === "EMPLOYEE" ? r.employeeOvertimeRate || 0 : r.mandorOvertimeRate || 0;
        const basePay = Math.round(baseRate * (r.isHalfDay ? 0.5 : 1));
        const otPay = Math.round((r.overtimeHours || 0) * otRate);
        const dayTotal = basePay + otPay;
        return [
          idx + 1,
          r.date,
          safeCell(subjectType === "EMPLOYEE" ? r.employeeName || "-" : r.mandorName),
          safeCell(subjectType === "EMPLOYEE" ? r.employeePosition || "-" : "Mandor"),
          safeCell(r.branchName),
          safeCell(r.mandorName),
          `${formatWibTime(r.checkInAt)}${r.isHalfDay ? " (1/2 Hari)" : ""}`,
          formatWibTime(r.checkOutAt),
          r.overtimeHours,
          basePay,
          otPay,
          dayTotal,
          safeCell(r.notes || "-"),
          resolvedLinks[idx].inUrl.startsWith("data:") ? "(Inline)" : resolvedLinks[idx].inUrl,
          resolvedLinks[idx].outUrl.startsWith("data:") ? "(Inline)" : resolvedLinks[idx].outUrl,
        ];
      });
      const csv = buildCsv(headers, csvRows);
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${fileName}"`,
        },
      });
    }

    const columns: ColumnSpec[] = [
      { header: "No", key: "no", width: 6, align: "center" },
      { header: "Tanggal", key: "date", width: 13, align: "center" },
      { header: "Nama", key: "name", width: 22, align: "left" },
      { header: "Role / Jabatan", key: "role", width: 16, align: "left" },
      { header: "Cabang", key: "branch", width: 20, align: "left" },
      { header: "Dicatat Oleh", key: "mandor", width: 18, align: "left" },
      { header: "Jam Masuk (WIB)", key: "checkIn", width: 15, align: "center" },
      { header: "Jam Lembur (WIB)", key: "checkOut", width: 16, align: "center" },
      { header: "Durasi Lembur (Jam)", key: "overtime", width: 14, align: "center", numFmt: "0.##" },
      { header: "Gaji Harian (Rp)", key: "basePay", width: 16, align: "right", numFmt: '"Rp "#,##0' },
      { header: "Bayaran Lembur (Rp)", key: "otPay", width: 18, align: "right", numFmt: '"Rp "#,##0' },
      { header: "Total Hari Ini (Rp)", key: "dayTotal", width: 18, align: "right", numFmt: '"Rp "#,##0' },
      { header: "Catatan", key: "notes", width: 24, align: "left" },
      { header: "Foto Masuk", key: "photoIn", width: 24, align: "center" },
      { header: "Foto Lembur", key: "photoOut", width: 24, align: "center" },
    ];

    const [preparedPhotos, lockedPayroll, openDebts] = await Promise.all([
      mapWithConcurrency(rows, PHOTO_CONCURRENCY, async (r) => {
        const [inPhoto, outPhoto] = await Promise.all([
          prepareExcelPhoto(r.photoUrl),
          prepareExcelPhoto(r.checkOutPhotoUrl),
        ]);
        return { inPhoto, outPhoto };
      }),
      db
        .select()
        .from(payrollRecords)
        .where(
          and(
            eq(payrollRecords.periodStart, startDate),
            eq(payrollRecords.periodEnd, endDate),
            eq(payrollRecords.subjectType, subjectType),
            eq(payrollRecords.status, "LOCKED")
          )
        ),
      db
        .select()
        .from(employeeDebts)
        .where(
          and(
            eq(employeeDebts.subjectType, subjectType),
            eq(employeeDebts.status, "OPEN"),
            gt(employeeDebts.remainingAmount, 0)
          )
        )
        .orderBy(asc(employeeDebts.createdAt)),
    ]);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Presensi Online";
    workbook.created = new Date();
    const worksheet = workbook.addWorksheet(sheetName);
    const subtitle = `Periode: ${startDate} s/d ${endDate}  |  Cabang: ${branchLabel}  |  Total Data: ${rows.length}`;
    styleTableSheet(worksheet, title, subtitle, columns);

    if (rows.length === 0) {
      addEmptyNoticeRow(worksheet, columns.length);
    } else {
      rows.forEach((r, idx) => {
        const { inPhoto, outPhoto } = preparedPhotos[idx];
        const hasPhoto = Boolean(inPhoto || outPhoto);
        const baseRate =
          subjectType === "EMPLOYEE" ? r.employeeBaseSalary || 0 : r.mandorBaseSalary || 0;
        const otRate =
          subjectType === "EMPLOYEE" ? r.employeeOvertimeRate || 0 : r.mandorOvertimeRate || 0;
        const basePay = Math.round(baseRate * (r.isHalfDay ? 0.5 : 1));
        const otPay = Math.round((r.overtimeHours || 0) * otRate);
        const dayTotal = basePay + otPay;

        const excelRow = worksheet.addRow({
          no: idx + 1,
          date: r.date,
          name: safeCell(subjectType === "EMPLOYEE" ? r.employeeName || "-" : r.mandorName),
          role: safeCell(subjectType === "EMPLOYEE" ? r.employeePosition || "-" : "Mandor"),
          branch: safeCell(r.branchName),
          mandor: safeCell(r.mandorName),
          checkIn: `${formatWibTime(r.checkInAt)}${r.isHalfDay ? " (1/2 Hari)" : ""}`,
          checkOut: formatWibTime(r.checkOutAt),
          overtime: r.overtimeHours,
          basePay,
          otPay,
          dayTotal,
          notes: safeCell(r.notes || "-"),
          photoIn: inPhoto ? "" : "-",
          photoOut: outPhoto ? "" : "-",
        });
        styleDataRow(excelRow, columns, idx, hasPhoto);
        if (inPhoto) {
          embedPhotoInCell(workbook, worksheet, inPhoto, 13, excelRow.number);
        }
        if (outPhoto) {
          embedPhotoInCell(workbook, worksheet, outPhoto, 14, excelRow.number);
        }
      });
    }

    // Sheet 2: Rekap Bayaran per Karyawan / Mandor
    const paySheet = workbook.addWorksheet("Rekap Bayaran");
    const payColumns: ColumnSpec[] = [
      { header: "No", key: "no", width: 6, align: "center" },
      { header: "Nama", key: "name", width: 24, align: "left" },
      { header: "Role / Jabatan", key: "role", width: 16, align: "left" },
      { header: "Hadir (Hari)", key: "days", width: 13, align: "center", numFmt: "0.##" },
      { header: "Tarif Harian (Rp)", key: "baseRate", width: 17, align: "right", numFmt: '"Rp "#,##0' },
      { header: "Lembur (Jam)", key: "otHours", width: 14, align: "center", numFmt: "0.##" },
      { header: "Tarif Lembur (Rp)", key: "otRate", width: 17, align: "right", numFmt: '"Rp "#,##0' },
      { header: "Gaji Kotor (Rp)", key: "gross", width: 18, align: "right", numFmt: '"Rp "#,##0' },
      { header: "Tunjangan (Rp)", key: "allowance", width: 16, align: "right", numFmt: '"Rp "#,##0' },
      { header: "Potongan / Bon (Rp)", key: "deduction", width: 19, align: "right", numFmt: '"Rp "#,##0' },
      { header: "Total Bayaran (Rp)", key: "netPay", width: 20, align: "right", numFmt: '"Rp "#,##0' },
      { header: "Sisa Bon (Rp)", key: "remainingDebt", width: 16, align: "right", numFmt: '"Rp "#,##0' },
    ];

    const lockedMap = new Map(lockedPayroll.map((p) => [p.subjectId, p]));
    const debtMap = new Map<number, number>();
    const debtInstallmentMap = new Map<number, number>();
    for (const d of openDebts) {
      const installment = Math.ceil(d.remainingAmount / Math.max(1, d.remainingTenor));
      debtMap.set(d.subjectId, (debtMap.get(d.subjectId) || 0) + d.remainingAmount);
      debtInstallmentMap.set(
        d.subjectId,
        (debtInstallmentMap.get(d.subjectId) || 0) + installment
      );
    }

    const personMap = new Map<
      number,
      {
        name: string;
        role: string;
        days: Map<string, number>;
        otHours: number;
        baseRate: number;
        otRate: number;
      }
    >();

    for (const r of rows) {
      const subjectId = subjectType === "EMPLOYEE" ? r.employeeId : r.mandorId;
      if (!subjectId) continue;
      const existing = personMap.get(subjectId) || {
        name: subjectType === "EMPLOYEE" ? r.employeeName || "-" : r.mandorName,
        role: subjectType === "EMPLOYEE" ? r.employeePosition || "-" : "Mandor",
        days: new Map<string, number>(),
        otHours: 0,
        baseRate:
          subjectType === "EMPLOYEE" ? r.employeeBaseSalary || 0 : r.mandorBaseSalary || 0,
        otRate:
          subjectType === "EMPLOYEE" ? r.employeeOvertimeRate || 0 : r.mandorOvertimeRate || 0,
      };
      const dayWeight = r.isHalfDay ? 0.5 : 1;
      existing.days.set(r.date, Math.max(existing.days.get(r.date) || 0, dayWeight));
      existing.otHours += Number(r.overtimeHours || 0);
      personMap.set(subjectId, existing);
    }

    const summaryEntries = Array.from(personMap.entries())
      .map(([subjectId, stat]) => {
        const locked = lockedMap.get(subjectId);
        if (locked) {
          const gross = Math.round(
            locked.totalDays * locked.baseRateSnapshot +
              locked.totalOvertimeHours * locked.overtimeRateSnapshot
          );
          return {
            name: stat.name,
            role: stat.role,
            days: locked.totalDays,
            baseRate: locked.baseRateSnapshot,
            otHours: Math.round(locked.totalOvertimeHours * 10) / 10,
            otRate: locked.overtimeRateSnapshot,
            gross,
            allowance: locked.allowance,
            deduction: locked.deduction,
            netPay: locked.totalSalary,
            remainingDebt: debtMap.get(subjectId) || 0,
          };
        }
        const days =
          Math.round(
            Array.from(stat.days.values()).reduce((sum, v) => sum + v, 0) * 10
          ) / 10;
        const otHours = Math.round(stat.otHours * 10) / 10;
        const gross = Math.round(days * stat.baseRate + otHours * stat.otRate);
        const debtBalance = debtMap.get(subjectId) || 0;
        const debtInstallment = debtInstallmentMap.get(subjectId) || 0;
        const debtCut = Math.min(gross, debtInstallment);
        const netPay = Math.max(0, gross - debtCut);
        return {
          name: stat.name,
          role: stat.role,
          days,
          baseRate: stat.baseRate,
          otHours,
          otRate: stat.otRate,
          gross,
          allowance: 0,
          deduction: debtCut,
          netPay,
          remainingDebt: Math.max(0, debtBalance - debtCut),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "id"));

    const payTitle =
      subjectType === "EMPLOYEE"
        ? "REKAP BAYARAN KARYAWAN"
        : "REKAP BAYARAN MANDOR";
    const payStatusLabel = lockedPayroll.length > 0 ? "Payroll Terkunci" : "Estimasi Draft";
    const paySubtitle = `Periode: ${startDate} s/d ${endDate}  |  Cabang: ${branchLabel}  |  Status: ${payStatusLabel}  |  Total Penerima: ${summaryEntries.length}`;
    styleTableSheet(paySheet, payTitle, paySubtitle, payColumns);

    if (summaryEntries.length === 0) {
      addEmptyNoticeRow(paySheet, payColumns.length);
    } else {
      let sumDays = 0;
      let sumOtHours = 0;
      let sumGross = 0;
      let sumAllowance = 0;
      let sumDeduction = 0;
      let sumNetPay = 0;
      let sumRemainingDebt = 0;

      summaryEntries.forEach((entry, idx) => {
        sumDays += entry.days;
        sumOtHours += entry.otHours;
        sumGross += entry.gross;
        sumAllowance += entry.allowance;
        sumDeduction += entry.deduction;
        sumNetPay += entry.netPay;
        sumRemainingDebt += entry.remainingDebt;

        const row = paySheet.addRow({
          no: idx + 1,
          name: safeCell(entry.name),
          role: safeCell(entry.role),
          days: entry.days,
          baseRate: entry.baseRate,
          otHours: entry.otHours,
          otRate: entry.otRate,
          gross: entry.gross,
          allowance: entry.allowance,
          deduction: entry.deduction,
          netPay: entry.netPay,
          remainingDebt: entry.remainingDebt,
        });
        styleDataRow(row, payColumns, idx, false, 26);
        row.getCell(11).font = {
          name: "Calibri",
          size: 10,
          bold: true,
          color: { argb: "FF0F172A" },
        };
      });

      const totalRow = paySheet.addRow({
        no: "",
        name: "TOTAL KESELURUHAN",
        role: "",
        days: sumDays,
        baseRate: "",
        otHours: Math.round(sumOtHours * 10) / 10,
        otRate: "",
        gross: sumGross,
        allowance: sumAllowance,
        deduction: sumDeduction,
        netPay: sumNetPay,
        remainingDebt: sumRemainingDebt,
      });
      totalRow.height = 28;
      payColumns.forEach((col, idx) => {
        const cell = totalRow.getCell(idx + 1);
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF0F172A" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
        cell.alignment = { vertical: "middle", horizontal: col.align ?? "left" };
        if (col.numFmt && typeof cell.value === "number") {
          cell.numFmt = col.numFmt;
        }
        cell.border = {
          top: { style: "medium", color: { argb: "FF0F172A" } },
          bottom: { style: "medium", color: { argb: "FF0F172A" } },
          left: { style: "thin", color: { argb: "FF94A3B8" } },
          right: { style: "thin", color: { argb: "FF94A3B8" } },
        };
      });
    }

    const buffer = await workbook.xlsx.writeBuffer();

    const idsToSchedule = rows
      .filter((r) => !r.photoPurgeAt && (Boolean(r.photoUrl) || Boolean(r.checkOutPhotoUrl)))
      .map((r) => r.id);
    if (idsToSchedule.length > 0) {
      await db
        .update(attendances)
        .set({ photoPurgeAt: computePhotoPurgeDate() })
        .where(and(inArray(attendances.id, idsToSchedule), isNull(attendances.photoPurgeAt)));
    }

    return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  } else if (type === "daily_reports") {
    const sheetName = "Laporan Harian";
    const title = "REKAP LAPORAN HARIAN PROYEK";

    const conditions = [
      gte(dailyReports.reportDate, startDate),
      lte(dailyReports.reportDate, endDate),
    ];
    if (parsedBranchId) {
      conditions.push(eq(dailyReports.branchId, parsedBranchId));
    }

    const rows = await db
      .select({
        id: dailyReports.id,
        reportDate: dailyReports.reportDate,
        createdAt: dailyReports.createdAt,
        branchName: branches.name,
        mandorName: users.fullName,
        summary: dailyReports.summary,
        issues: dailyReports.issues,
        photoUrl: dailyReports.photoUrl,
        photoPurgeAt: dailyReports.photoPurgeAt,
      })
      .from(dailyReports)
      .innerJoin(users, eq(dailyReports.mandorId, users.id))
      .innerJoin(branches, eq(dailyReports.branchId, branches.id))
      .where(and(...conditions))
      .orderBy(desc(dailyReports.reportDate), desc(dailyReports.createdAt));

    if (format === "csv") {
      const resolvedLinks = await mapWithConcurrency(rows, PHOTO_CONCURRENCY, async (r) =>
        (await resolvePhotoUrl(r.photoUrl)) || "-"
      );
      const headers = [
        "No",
        "Tanggal",
        "Waktu Input (WIB)",
        "Cabang",
        "Mandor",
        "Ringkasan Pekerjaan",
        "Kendala Lapangan",
        "Foto Dokumentasi",
      ];
      const csvRows = rows.map((r, idx) => [
        idx + 1,
        r.reportDate,
        formatWibTime(r.createdAt),
        safeCell(r.branchName),
        safeCell(r.mandorName),
        safeCell(r.summary),
        safeCell(r.issues || "-"),
        resolvedLinks[idx].startsWith("data:") ? "(Inline)" : resolvedLinks[idx],
      ]);
      const csv = buildCsv(headers, csvRows);
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${fileName}"`,
        },
      });
    }

    const columns: ColumnSpec[] = [
      { header: "No", key: "no", width: 6, align: "center", valign: "top" },
      { header: "Tanggal", key: "date", width: 13, align: "center", valign: "top" },
      { header: "Waktu Input (WIB)", key: "time", width: 16, align: "center", valign: "top" },
      { header: "Cabang", key: "branch", width: 20, align: "left", valign: "top" },
      { header: "Mandor", key: "mandor", width: 20, align: "left", valign: "top" },
      { header: "Ringkasan Pekerjaan", key: "summary", width: 42, align: "left", valign: "top" },
      { header: "Kendala Lapangan", key: "issues", width: 32, align: "left", valign: "top" },
      { header: "Foto Dokumentasi", key: "photo", width: 28, align: "center", valign: "middle" },
    ];

    const preparedPhotos = await mapWithConcurrency(rows, PHOTO_CONCURRENCY, (r) =>
      prepareExcelPhoto(r.photoUrl)
    );

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Presensi Online";
    workbook.created = new Date();
    const worksheet = workbook.addWorksheet(sheetName);
    const withPhotoCount = preparedPhotos.filter(Boolean).length;
    const subtitle = `Periode: ${startDate} s/d ${endDate}  |  Cabang: ${branchLabel}  |  Total Laporan: ${rows.length} (${withPhotoCount} dengan foto)`;
    styleTableSheet(worksheet, title, subtitle, columns);

    if (rows.length === 0) {
      addEmptyNoticeRow(worksheet, columns.length);
    } else {
      rows.forEach((r, idx) => {
        const photo = preparedPhotos[idx];
        const summaryText = safeCell(r.summary);
        const issuesText = safeCell(r.issues || "-");
        const excelRow = worksheet.addRow({
          no: idx + 1,
          date: r.reportDate,
          time: formatWibTime(r.createdAt),
          branch: safeCell(r.branchName),
          mandor: safeCell(r.mandorName),
          summary: summaryText,
          issues: issuesText,
          photo: photo ? "" : "-",
        });
        const estimatedHeight = estimateTextRowHeight(
          [
            { text: summaryText, width: 42 },
            { text: issuesText, width: 32 },
          ],
          28
        );
        styleDataRow(excelRow, columns, idx, Boolean(photo), estimatedHeight);
        if (photo) {
          embedPhotoInCell(workbook, worksheet, photo, 7, excelRow.number);
        }
      });
    }

    const buffer = await workbook.xlsx.writeBuffer();

    const reportIdsToSchedule = rows
      .filter((r) => !r.photoPurgeAt && Boolean(r.photoUrl))
      .map((r) => r.id);
    if (reportIdsToSchedule.length > 0) {
      await db
        .update(dailyReports)
        .set({ photoPurgeAt: computePhotoPurgeDate() })
        .where(
          and(inArray(dailyReports.id, reportIdsToSchedule), isNull(dailyReports.photoPurgeAt))
        );
    }

    return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  }

  return NextResponse.json({ error: "Tipe export tidak dikenal." }, { status: 400 });
}
