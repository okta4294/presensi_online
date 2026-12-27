import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isObjectStorageConfigured } from "@/lib/storage";
import { AdminApp } from "@/components/admin-app";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "ADMIN") redirect("/mandor");

  return (
    <AdminApp
      adminName={session.fullName}
      objectStorageConfigured={isObjectStorageConfigured()}
    />
  );
}
