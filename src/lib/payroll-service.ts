import { and, asc, eq, gt, gte, isNull, lte, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  attendances,
  employeeDebts,
  employees,
  payrollRecords,
  payrollSettings,
  users,
} from "@/db/schema";
import { getTodayWibDate, getWeeklyPayPeriodWib } from "@/lib/utils";

const DEFAULT_PAYDAY_WEEKDAY = 4; // Kamis

export interface PayrollRow {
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
  debtBalance: number;
  debtInstallment: number;
  debtDeduction: number;
  totalSalary: number;
  status: "DRAFT" | "LOCKED";
  lockedAt: string | null;
}

export async function computeDraftPayrollRows(
  periodStart: string,
  periodEnd: string,
  preloadedAttendances?: (typeof attendances.$inferSelect)[]
): Promise<PayrollRow[]> {
  const [allEmployees, allMandors, periodAttendances, openDebts] = await Promise.all([
    db.select().from(employees).orderBy(asc(employees.fullName)),
    db
      .select()
      .from(users)
      .where(eq(users.role, "MANDOR"))
      .orderBy(asc(users.fullName)),
    preloadedAttendances
      ? Promise.resolve(preloadedAttendances)
      : db
          .select()
          .from(attendances)
          .where(
            and(gte(attendances.date, periodStart), lte(attendances.date, periodEnd))
          ),
    db
      .select()
      .from(employeeDebts)
      .where(
        and(eq(employeeDebts.status, "OPEN"), gt(employeeDebts.remainingAmount, 0))
      )
      .orderBy(asc(employeeDebts.createdAt)),
  ]);

  const debtMap = new Map<string, number>();
  const debtInstallmentMap = new Map<string, number>();
  for (const d of openDebts) {
    const key = `${d.subjectType}:${d.subjectId}`;
    const installment = Math.ceil(d.remainingAmount / Math.max(1, d.remainingTenor));
    debtMap.set(key, (debtMap.get(key) || 0) + d.remainingAmount);
    debtInstallmentMap.set(key, (debtInstallmentMap.get(key) || 0) + installment);
  }

  const empStats = new Map<number, { days: Map<string, number>; overtime: number }>();
  const mandorStats = new Map<number, { days: Map<string, number>; overtime: number }>();

  for (const att of periodAttendances) {
    const dayWeight = att.isHalfDay ? 0.5 : 1;
    if (att.subjectType === "EMPLOYEE" && att.employeeId) {
      const cur = empStats.get(att.employeeId) || { days: new Map<string, number>(), overtime: 0 };
      cur.days.set(att.date, Math.max(cur.days.get(att.date) || 0, dayWeight));
      cur.overtime += Number(att.overtimeHours || 0);
      empStats.set(att.employeeId, cur);
    } else if (att.subjectType === "MANDOR") {
      const cur = mandorStats.get(att.mandorId) || { days: new Map<string, number>(), overtime: 0 };
      cur.days.set(att.date, Math.max(cur.days.get(att.date) || 0, dayWeight));
      cur.overtime += Number(att.overtimeHours || 0);
      mandorStats.set(att.mandorId, cur);
    }
  }

  const items: PayrollRow[] = [];

  for (const emp of allEmployees) {
    const stat = empStats.get(emp.id);
    const totalDays = stat
      ? Math.round(Array.from(stat.days.values()).reduce((sum, v) => sum + v, 0) * 10) / 10
      : 0;
    const totalOvertimeHours = stat ? Math.round(stat.overtime * 10) / 10 : 0;
    const debtBalance = debtMap.get(`EMPLOYEE:${emp.id}`) || 0;
    const debtInstallment = debtInstallmentMap.get(`EMPLOYEE:${emp.id}`) || 0;
    if (!emp.isActive && totalDays === 0 && debtBalance === 0) continue;
    const grossSalary = Math.round(
      totalDays * emp.baseSalary + totalOvertimeHours * emp.overtimeRate
    );
    const debtDeduction = Math.min(grossSalary, debtInstallment);
    const totalSalary = Math.max(0, grossSalary - debtDeduction);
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
      debtBalance,
      debtInstallment,
      debtDeduction,
      totalSalary,
      status: "DRAFT",
      lockedAt: null,
    });
  }

  for (const m of allMandors) {
    const stat = mandorStats.get(m.id);
    const totalDays = stat
      ? Math.round(Array.from(stat.days.values()).reduce((sum, v) => sum + v, 0) * 10) / 10
      : 0;
    const totalOvertimeHours = stat ? Math.round(stat.overtime * 10) / 10 : 0;
    const debtBalance = debtMap.get(`MANDOR:${m.id}`) || 0;
    const debtInstallment = debtInstallmentMap.get(`MANDOR:${m.id}`) || 0;
    if (!m.isActive && totalDays === 0 && debtBalance === 0) continue;
    const grossSalary = Math.round(
      totalDays * m.baseSalary + totalOvertimeHours * m.overtimeRate
    );
    const debtDeduction = Math.min(grossSalary, debtInstallment);
    const totalSalary = Math.max(0, grossSalary - debtDeduction);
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
      debtBalance,
      debtInstallment,
      debtDeduction,
      totalSalary,
      status: "DRAFT",
      lockedAt: null,
    });
  }

  return items;
}

export async function getPaydayWeekday(): Promise<number> {
  const [row] = await db
    .select({ paydayWeekday: payrollSettings.paydayWeekday })
    .from(payrollSettings)
    .where(eq(payrollSettings.id, 1))
    .limit(1);
  return row ? row.paydayWeekday : DEFAULT_PAYDAY_WEEKDAY;
}

export async function lockPeriodAutomatically(
  periodStart: string,
  periodEnd: string
): Promise<boolean> {
  const existingLocked = await db
    .select({ id: payrollRecords.id })
    .from(payrollRecords)
    .where(
      and(
        eq(payrollRecords.periodStart, periodStart),
        eq(payrollRecords.periodEnd, periodEnd),
        eq(payrollRecords.status, "LOCKED")
      )
    )
    .limit(1);

  if (existingLocked.length > 0) return false;

  const periodAttendances = await db
    .select()
    .from(attendances)
    .where(
      and(gte(attendances.date, periodStart), lte(attendances.date, periodEnd))
    );

  // Jangan kunci minggu kosong yang tidak ada aktivitas absensi sama sekali
  if (periodAttendances.length === 0) return false;

  const draftRows = await computeDraftPayrollRows(
    periodStart,
    periodEnd,
    periodAttendances
  );

  const now = new Date();
  const debtSettlements: {
    subjectType: "EMPLOYEE" | "MANDOR";
    subjectId: number;
    amountToDeduct: number;
  }[] = [];

  const rowsToInsert: (typeof payrollRecords.$inferInsert)[] = draftRows.map((row) => {
    if (row.debtDeduction > 0) {
      debtSettlements.push({
        subjectType: row.subjectType,
        subjectId: row.subjectId,
        amountToDeduct: row.debtDeduction,
      });
    }
    return {
      periodStart,
      periodEnd,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      subjectName: row.subjectName,
      totalDays: row.totalDays,
      totalOvertimeHours: row.totalOvertimeHours,
      baseRateSnapshot: row.baseRate,
      overtimeRateSnapshot: row.overtimeRate,
      allowance: 0,
      deduction: row.debtDeduction,
      totalSalary: row.totalSalary,
      status: "LOCKED",
      lockedAt: now,
    };
  });

  if (rowsToInsert.length === 0) return false;

  try {
    await db.insert(payrollRecords).values(rowsToInsert);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "23505") return false;
    throw err;
  }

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

  return true;
}

export async function autoLockCompletedPayPeriods(): Promise<number> {
  const paydayWeekday = await getPaydayWeekday();
  const todayWib = getTodayWibDate();
  let lockedCount = 0;

  // Periksa hingga 2 periode mingguan terakhir yang sudah berakhir (endDate < todayWib)
  for (const offset of [-2, -1]) {
    const period = getWeeklyPayPeriodWib(paydayWeekday, offset);
    if (period.end < todayWib) {
      const didLock = await lockPeriodAutomatically(period.start, period.end);
      if (didLock) lockedCount++;
    }
  }

  return lockedCount;
}

export interface UnexportedPaydayAlert {
  periodStart: string;
  periodEnd: string;
  isTodayPayday: boolean;
  unexportedEmployees: number;
  unexportedMandors: number;
}

export async function getUnexportedPaydayAlerts(): Promise<{
  paydayWeekday: number;
  alerts: UnexportedPaydayAlert[];
}> {
  const paydayWeekday = await getPaydayWeekday();
  const todayWib = getTodayWibDate();
  const alerts: UnexportedPaydayAlert[] = [];

  const candidateOffsets: number[] = [-1];
  const currentPeriod = getWeeklyPayPeriodWib(paydayWeekday, 0);
  if (todayWib === currentPeriod.end) {
    candidateOffsets.push(0);
  }

  for (const offset of candidateOffsets) {
    const period = getWeeklyPayPeriodWib(paydayWeekday, offset);
    const unexportedRows = await db
      .select({
        subjectType: attendances.subjectType,
      })
      .from(attendances)
      .where(
        and(
          gte(attendances.date, period.start),
          lte(attendances.date, period.end),
          isNull(attendances.photoPurgeAt),
          ne(attendances.photoUrl, "")
        )
      );

    if (unexportedRows.length === 0) continue;

    let unexportedEmployees = 0;
    let unexportedMandors = 0;
    for (const r of unexportedRows) {
      if (r.subjectType === "EMPLOYEE") unexportedEmployees++;
      else unexportedMandors++;
    }

    alerts.push({
      periodStart: period.start,
      periodEnd: period.end,
      isTodayPayday: offset === 0,
      unexportedEmployees,
      unexportedMandors,
    });
  }

  return { paydayWeekday, alerts };
}
