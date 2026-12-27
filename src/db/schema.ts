import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  real,
  doublePrecision,
  pgEnum,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["ADMIN", "MANDOR"]);
export const subjectTypeEnum = pgEnum("subject_type", ["EMPLOYEE", "MANDOR"]);
export const payrollStatusEnum = pgEnum("payroll_status", ["DRAFT", "LOCKED"]);

export const branches = pgTable("branches", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  address: text("address").default("").notNull(),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  fullName: text("full_name").notNull(),
  role: userRoleEnum("role").default("MANDOR").notNull(),
  branchId: integer("branch_id").references(() => branches.id, { onDelete: "set null" }),
  baseSalary: integer("base_salary").default(0).notNull(),
  overtimeRate: integer("overtime_rate").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const employees = pgTable("employees", {
  id: serial("id").primaryKey(),
  fullName: text("full_name").notNull(),
  position: text("position").default("Pekerja Lapangan").notNull(),
  branchId: integer("branch_id").references(() => branches.id, { onDelete: "set null" }),
  baseSalary: integer("base_salary").default(0).notNull(),
  overtimeRate: integer("overtime_rate").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const attendances = pgTable("attendances", {
  id: serial("id").primaryKey(),
  subjectType: subjectTypeEnum("subject_type").notNull(),
  employeeId: integer("employee_id").references(() => employees.id, { onDelete: "set null" }),
  mandorId: integer("mandor_id")
    .references(() => users.id, { onDelete: "restrict" })
    .notNull(),
  branchId: integer("branch_id")
    .references(() => branches.id, { onDelete: "restrict" })
    .notNull(),
  date: text("date").notNull(), // YYYY-MM-DD (WIB)
  checkInAt: timestamp("check_in_at", { withTimezone: true }),
  checkOutAt: timestamp("check_out_at", { withTimezone: true }),
  overtimeHours: real("overtime_hours").default(0).notNull(),
  photoUrl: text("photo_url").notNull(),
  checkOutPhotoUrl: text("check_out_photo_url"),
  notes: text("notes").default("").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const dailyReports = pgTable("daily_reports", {
  id: serial("id").primaryKey(),
  mandorId: integer("mandor_id")
    .references(() => users.id, { onDelete: "restrict" })
    .notNull(),
  branchId: integer("branch_id")
    .references(() => branches.id, { onDelete: "restrict" })
    .notNull(),
  reportDate: text("report_date").notNull(), // YYYY-MM-DD (WIB)
  summary: text("summary").notNull(),
  issues: text("issues").default("").notNull(),
  photoUrl: text("photo_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const payrollRecords = pgTable(
  "payroll_records",
  {
    id: serial("id").primaryKey(),
    periodStart: text("period_start").notNull(), // YYYY-MM-DD
    periodEnd: text("period_end").notNull(), // YYYY-MM-DD
    subjectType: subjectTypeEnum("subject_type").notNull(),
    subjectId: integer("subject_id").notNull(),
    subjectName: text("subject_name").notNull(),
    totalDays: integer("total_days").default(0).notNull(),
    totalOvertimeHours: real("total_overtime_hours").default(0).notNull(),
    baseRateSnapshot: integer("base_rate_snapshot").default(0).notNull(),
    overtimeRateSnapshot: integer("overtime_rate_snapshot").default(0).notNull(),
    allowance: integer("allowance").default(0).notNull(),
    deduction: integer("deduction").default(0).notNull(),
    totalSalary: integer("total_salary").default(0).notNull(),
    status: payrollStatusEnum("status").default("DRAFT").notNull(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("payroll_period_subject_uidx").on(
      table.periodStart,
      table.periodEnd,
      table.subjectType,
      table.subjectId
    ),
  ]
);
