import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { autoLockCompletedPayPeriods } from "@/lib/payroll-service";
import { purgeExpiredPhotos } from "@/lib/photo-purge";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  const isCronAuthorized = Boolean(
    cronSecret && authHeader === `Bearer ${cronSecret}`
  );

  if (!isCronAuthorized) {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const [purgeResult, autoLockedPeriods] = await Promise.all([
    purgeExpiredPhotos(),
    autoLockCompletedPayPeriods(),
  ]);
  return NextResponse.json({ ok: true, ...purgeResult, autoLockedPeriods });
}
