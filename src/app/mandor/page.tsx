import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { branches, users } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { MandorApp } from "@/components/mandor-app";

export const dynamic = "force-dynamic";

export default async function MandorPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "MANDOR") redirect("/admin");

  const [mandor] = await db
    .select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      branchId: users.branchId,
      isActive: users.isActive,
      branchName: branches.name,
    })
    .from(users)
    .leftJoin(branches, eq(users.branchId, branches.id))
    .where(eq(users.id, session.userId))
    .limit(1);

  if (!mandor || !mandor.isActive) redirect("/login");

  return (
    <MandorApp
      user={{
        id: mandor.id,
        fullName: mandor.fullName,
        username: mandor.username,
        branchId: mandor.branchId,
        branchName: mandor.branchName || "Belum ada cabang",
      }}
    />
  );
}
