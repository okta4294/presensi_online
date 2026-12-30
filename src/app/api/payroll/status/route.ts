import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  autoLockCompletedPayPeriods,
  getUnexportedPaydayAlerts,
} from "@/lib/payroll-service";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const autoLockedCount = await autoLockCompletedPayPeriods().catch(() => 0);
  const { paydayWeekday, alerts } = await getUnexportedPaydayAlerts();

  return NextResponse.json({
    paydayWeekday,
    autoLockedCount,
    alerts,
  });
}
