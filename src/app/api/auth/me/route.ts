import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { branches, users } from "@/db/schema";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  const found = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      role: users.role,
      branchId: users.branchId,
      isActive: users.isActive,
      branchName: branches.name,
    })
    .from(users)
    .leftJoin(branches, eq(users.branchId, branches.id))
    .where(eq(users.id, session.userId))
    .limit(1);

  if (!found[0] || !found[0].isActive) {
    return NextResponse.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  return NextResponse.json({ user: found[0] });
}
