import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { employeeDebts, payrollRecords } from "@/db/schema";
import { getSession } from "@/lib/auth";
import {
  autoLockCompletedPayPeriods,
  computeDraftPayrollRows,
  type PayrollRow,
} from "@/lib/payroll-service";
import { getMonthRangeWib } from "@/lib/utils";

export const dynamic = "force-dynamic";

async function computePayroll(startDate: string, endDate: string): Promise<{
  isLocked: boolean;
  items: PayrollRow[];
}> {
  const locked = await db
    .select()
    .from(payrollRecords)
    .where(
      and(
        eq(payrollRecords.periodStart, startDate),
        eq(payrollRecords.periodEnd, endDate),
        eq(payrollRecords.status, "LOCKED")
      )
    )
    .orderBy(asc(payrollRecords.subjectType), asc(payrollRecords.subjectName));

  if (locked.length > 0) {
    return {
      isLocked: true,
      items: locked.map((r) => ({
        subjectType: r.subjectType,
        subjectId: r.subjectId,
        subjectName: r.subjectName,
        positionOrRole: r.subjectType === "MANDOR" ? "Mandor" : "Karyawan",
        totalDays: r.totalDays,
        totalOvertimeHours: r.totalOvertimeHours,
        baseRate: r.baseRateSnapshot,
        overtimeRate: r.overtimeRateSnapshot,
        allowance: r.allowance,
        deduction: r.deduction,
        debtBalance: 0,
        debtInstallment: 0,
        debtDeduction: 0,
        totalSalary: r.totalSalary,
        status: "LOCKED",
        lockedAt: r.lockedAt ? r.lockedAt.toISOString() : null,
      })),
    };
  }

  const items = await computeDraftPayrollRows(startDate, endDate);
  return { isLocked: false, items };
}

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const defaultRange = getMonthRangeWib();
  const startDate = request.nextUrl.searchParams.get("startDate") || defaultRange.start;
  const endDate = request.nextUrl.searchParams.get("endDate") || defaultRange.end;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return NextResponse.json(
      { error: "Format tanggal periode harus YYYY-MM-DD." },
      { status: 400 }
    );
  }

  await autoLockCompletedPayPeriods().catch(() => {});

  const data = await computePayroll(startDate, endDate);
  return NextResponse.json({
    periodStart: startDate,
    periodEnd: endDate,
    ...data,
  });
}

const lockSchema = z.object({
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adjustments: z
    .array(
      z.object({
        subjectType: z.enum(["EMPLOYEE", "MANDOR"]),
        subjectId: z.number().int().positive(),
        allowance: z.coerce.number().int().min(0).default(0),
        deduction: z.coerce.number().int().min(0).default(0),
      })
    )
    .optional()
    .default([]),
});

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
  const parsed = lockSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Rentang periode payroll tidak valid." },
      { status: 400 }
    );
  }

  const { periodStart, periodEnd, adjustments } = parsed.data;
  const computed = await computePayroll(periodStart, periodEnd);

  if (computed.isLocked) {
    return NextResponse.json(
      { error: "Periode payroll ini sudah dikunci sebelumnya." },
      { status: 409 }
    );
  }

  if (computed.items.length === 0) {
    return NextResponse.json(
      { error: "Tidak ada data karyawan atau mandor untuk dikunci." },
      { status: 400 }
    );
  }

  const adjMap = new Map(
    adjustments.map((a) => [`${a.subjectType}:${a.subjectId}`, a])
  );
  const now = new Date();

  const debtSettlements: {
    subjectType: "EMPLOYEE" | "MANDOR";
    subjectId: number;
    amountToDeduct: number;
  }[] = [];

  const rowsToInsert = computed.items.map((item) => {
    const adj = adjMap.get(`${item.subjectType}:${item.subjectId}`);
    const allowance = adj ? adj.allowance : 0;
    const extraDeduction = adj ? adj.deduction : 0;
    const grossWithAllowance = Math.round(
      item.totalDays * item.baseRate +
        item.totalOvertimeHours * item.overtimeRate +
        allowance
    );
    const availableForDebt = Math.max(0, grossWithAllowance - extraDeduction);
    const actualDebtDeducted = Math.min(availableForDebt, item.debtInstallment);
    const totalDeduction = extraDeduction + actualDebtDeducted;
    const totalSalary = Math.max(0, grossWithAllowance - totalDeduction);

    if (actualDebtDeducted > 0) {
      debtSettlements.push({
        subjectType: item.subjectType,
        subjectId: item.subjectId,
        amountToDeduct: actualDebtDeducted,
      });
    }

    return {
      periodStart,
      periodEnd,
      subjectType: item.subjectType,
      subjectId: item.subjectId,
      subjectName: item.subjectName,
      totalDays: item.totalDays,
      totalOvertimeHours: item.totalOvertimeHours,
      baseRateSnapshot: item.baseRate,
      overtimeRateSnapshot: item.overtimeRate,
      allowance,
      deduction: totalDeduction,
      totalSalary,
      status: "LOCKED" as const,
      lockedAt: now,
    };
  });

  try {
    await db.insert(payrollRecords).values(rowsToInsert);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "23505") {
      return NextResponse.json(
        { error: "Periode payroll ini sudah dikunci sebelumnya." },
        { status: 409 }
      );
    }
    throw err;
  }

  // Potong saldo bon/hutang secara FIFO dari hutang tertua
  for (const settlement of debtSettlements) {
    let remainingToDeduct = settlement.amountToDeduct;
    const openRows = await db
      .select()
      .from(employeeDebts)
      .where(
        and(
          eq(employeeDebts.subjectType, settlement.subjectType),
          eq(employeeDebts.subjectId, settlement.subjectId),
          eq(employeeDebts.status, "OPEN"),
          gt(employeeDebts.remainingAmount, 0)
        )
      )
      .orderBy(asc(employeeDebts.createdAt));

    for (const debtRow of openRows) {
      if (remainingToDeduct <= 0) break;
      const scheduled = Math.ceil(
        debtRow.remainingAmount / Math.max(1, debtRow.remainingTenor)
      );
      const cut = Math.min(scheduled, debtRow.remainingAmount, remainingToDeduct);
      const nextRemaining = debtRow.remainingAmount - cut;
      const nextRemainingTenor =
        nextRemaining === 0 ? 0 : Math.max(1, debtRow.remainingTenor - 1);
      await db
        .update(employeeDebts)
        .set({
          remainingAmount: nextRemaining,
          remainingTenor: nextRemainingTenor,
          status: nextRemaining === 0 ? "PAID" : "OPEN",
          paidAt: nextRemaining === 0 ? now : null,
        })
        .where(eq(employeeDebts.id, debtRow.id));
      remainingToDeduct -= cut;
    }
  }
  const finalData = await computePayroll(periodStart, periodEnd);
  return NextResponse.json({
    periodStart,
    periodEnd,
    ...finalData,
  });
}
