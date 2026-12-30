import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function getTodayWibDate(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(date);
}

export function formatWibTime(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return "—";
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d) + " WIB";
}

export function formatWibDateShort(dateStr: string): string {
  if (!dateStr) return "—";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
}

export function getMonthRangeWib(date: Date = new Date()): { start: string; end: string } {
  const today = getTodayWibDate(date);
  const [y, m] = today.split("-");
  const start = `${y}-${m}-01`;
  return { start, end: today };
}

export const WEEKDAY_LABELS_ID = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
] as const;

export function getWeeklyPayPeriodWib(
  paydayWeekday: number,
  weekOffset: number = 0,
  baseDate: Date = new Date()
): { start: string; end: string; paydayLabel: string } {
  const safeDay = ((Math.trunc(paydayWeekday) % 7) + 7) % 7;
  const todayStr = getTodayWibDate(baseDate);
  const [y, m, d] = todayStr.split("-").map(Number);
  const anchor = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const currentWeekday = anchor.getUTCDay();
  const daysUntilPayday = (safeDay - currentWeekday + 7) % 7;

  const endDate = new Date(anchor);
  endDate.setUTCDate(endDate.getUTCDate() + daysUntilPayday + weekOffset * 7);

  const startDate = new Date(endDate);
  startDate.setUTCDate(startDate.getUTCDate() - 6);

  const fmt = (dt: Date) => dt.toISOString().slice(0, 10);
  return {
    start: fmt(startDate),
    end: fmt(endDate),
    paydayLabel: WEEKDAY_LABELS_ID[safeDay],
  };
}
