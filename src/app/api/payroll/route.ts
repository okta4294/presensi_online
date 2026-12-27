import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attendances, employees, payrollRecords, users } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { getMonthRangeWib } from "@/lib/utils";

export const dynamic = "force-dynamic";

interface PayrollRow {
  subjectType: "EMPLOYEE" | "MANDOR";
  subjectId: number;
  subjectName: string;
  positionOrRole: string;
  totalDays: number;
  totalOvertimeHours: number;
  baseRate: number;
  overtimeRate: number;
  allowance: number;
  deduction: number;
  totalSalary: number;
  status: "DRAFT" | "LOCKED";
  lockedAt: string | null;
}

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
        totalSalary: r.totalSalary,
        status: "LOCKED",
        lockedAt: r.lockedAt ? r.lockedAt.toISOString() : null,
      })),
    };
  }

  const [allEmployees, allMandors, periodAttendances] = await Promise.all([
    db.select().from(employees).orderBy(asc(employees.fullName)),
    db
      .select()
      .from(users)
      .where(eq(users.role, "MANDOR"))
      .orderBy(asc(users.fullName)),
    db
      .select()
      .from(attendances)
      .where(
        and(gte(attendances.date, startDate), lte(attendances.date, endDate))
      ),
  ]);

  const empStats = new Map<number, { days: Set<string>; overtime: number }>();
  const mandorStats = new Map<number, { days: Set<string>; overtime: number }>();

  for (const att of periodAttendances) {
    if (att.subjectType === "EMPLOYEE" && att.employeeId) {
      const cur = empStats.get(att.employeeId) || { days: new Set(), overtime: 0 };
      cur.days.add(att.date);
      cur.overtime += Number(att.overtimeHours || 0);
      empStats.set(att.employeeId, cur);
    } else if (att.subjectType === "MANDOR") {
      const cur = mandorStats.get(att.mandorId) || { days: new Set(), overtime: 0 };
      cur.days.add(att.date);
      cur.overtime += Number(att.overtimeHours || 0);
      mandorStats.set(att.mandorId, cur);
    }
  }

  const items: PayrollRow[] = [];

  for (const emp of allEmployees) {
    const stat = empStats.get(emp.id);
    const totalDays = stat ? stat.days.size : 0;
    const totalOvertimeHours = stat ? Math.round(stat.overtime * 10) / 10 : 0;
    if (!emp.isActive && totalDays === 0) continue;
    const totalSalary = Math.round(
      totalDays * emp.baseSalary + totalOvertimeHours * emp.overtimeRate
    );
    items.push({
      subjectType: "EMPLOYEE",
      subjectId: emp.id,
      subjectName: emp.fullName,
      positionOrRole: emp.position,
      totalDays,
      totalOvertimeHours,
      baseRate: emp.baseSalary,
      overtimeRate: emp.overtimeRate,
      allowance: 0,
      deduction: 0,
      totalSalary,
      status: "DRAFT",
      lockedAt: null,
    });
  }

  for (const m of allMandors) {
    const stat = mandorStats.get(m.id);
    const totalDays = stat ? stat.days.size : 0;
    const totalOvertimeHours = stat ? Math.round(stat.overtime * 10) / 10 : 0;
    if (!m.isActive && totalDays === 0) continue;
    const totalSalary = Math.round(
      totalDays * m.baseSalary + totalOvertimeHours * m.overtimeRate
    );
    items.push({
      subjectType: "MANDOR",
      subjectId: m.id,
      subjectName: m.fullName,
      positionOrRole: "Mandor",
      totalDays,
      totalOvertimeHours,
      baseRate: m.baseSalary,
      overtimeRate: m.overtimeRate,
      allowance: 0,
      deduction: 0,
      totalSalary,
      status: "DRAFT",
      lockedAt: null,
    });
  }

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

  const rowsToInsert = computed.items.map((item) => {
    const adj = adjMap.get(`${item.subjectType}:${item.subjectId}`);
    const allowance = adj ? adj.allowance : 0;
    const deduction = adj ? adj.deduction : 0;
    const totalSalary = Math.max(
      0,
      Math.round(
        item.totalDays * item.baseRate +
          item.totalOvertimeHours * item.overtimeRate +
          allowance -
          deduction
      )
    );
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
      deduction,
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
  const finalData = await computePayroll(periodStart, periodEnd);
  return NextResponse.json({
    periodStart,
    periodEnd,
    ...finalData,
  });
}
