import { config } from "dotenv";
config({ path: ".env" });

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb } from "./index";
import { branches, employees, users } from "./schema";

async function seed() {
  const db = getDb();

  // 1. Seed default branches if empty
  let existingBranches = await db.select().from(branches);
  if (existingBranches.length === 0) {
    existingBranches = await db
      .insert(branches)
      .values([
        { name: "Proyek Utara", address: "Jl. Pembangunan No. 12, Jakarta Utara" },
        { name: "Cabang Timur", address: "Kawasan Industri Blok B4, Bekasi" },
      ])
      .returning();
  }

  const primaryBranch = existingBranches[0];

  // 2. Seed Admin account
  const existingAdmin = await db
    .select()
    .from(users)
    .where(eq(users.username, "admin"));

  if (existingAdmin.length === 0) {
    const adminHash = await bcrypt.hash("admin123", 10);
    await db.insert(users).values({
      username: "admin",
      passwordHash: adminHash,
      fullName: "Admin Owner",
      role: "ADMIN",
      branchId: null,
      baseSalary: 0,
      overtimeRate: 0,
      isActive: true,
    });
  }

  // 3. Seed sample Mandor account
  const existingMandor = await db
    .select()
    .from(users)
    .where(eq(users.username, "mandor1"));

  if (existingMandor.length === 0 && primaryBranch) {
    const mandorHash = await bcrypt.hash("mandor123", 10);
    await db.insert(users).values({
      username: "mandor1",
      passwordHash: mandorHash,
      fullName: "Budi Santoso",
      role: "MANDOR",
      branchId: primaryBranch.id,
      baseSalary: 200000,
      overtimeRate: 30000,
      isActive: true,
    });
  }

  // 4. Seed sample Employees if empty
  const existingEmployees = await db.select().from(employees);
  if (existingEmployees.length === 0) {
    await db.insert(employees).values([
      {
        fullName: "Ahmad Fauzi",
        position: "Tukang Utama",
        baseSalary: 165000,
        overtimeRate: 25000,
        isActive: true,
      },
      {
        fullName: "Slamet Riyadi",
        position: "Helper Lapangan",
        baseSalary: 135000,
        overtimeRate: 20000,
        isActive: true,
      },
      {
        fullName: "Dedi Kurniawan",
        position: "Teknisi Listrik",
        baseSalary: 175000,
        overtimeRate: 25000,
        isActive: true,
      },
    ]);
  }

  console.log("Seed selesai: admin/admin123 & mandor1/mandor123 siap dipakai.");
}

seed().catch((err) => {
  console.error("Seed gagal:", err);
  process.exit(1);
});
