import { and, eq, isNotNull, lte, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { attendances, dailyReports } from "@/db/schema";
import { deletePhotoFromStorage } from "@/lib/storage";

export const PHOTO_PURGE_GRACE_DAYS = 7;

export function computePhotoPurgeDate(baseDate: Date = new Date()): Date {
  return new Date(baseDate.getTime() + PHOTO_PURGE_GRACE_DAYS * 24 * 60 * 60 * 1000);
}

export async function purgeExpiredPhotos(): Promise<{
  attendancesPurged: number;
  reportsPurged: number;
}> {
  const now = new Date();

  const expiredAttendances = await db
    .select({
      id: attendances.id,
      photoUrl: attendances.photoUrl,
      checkOutPhotoUrl: attendances.checkOutPhotoUrl,
    })
    .from(attendances)
    .where(
      and(
        isNotNull(attendances.photoPurgeAt),
        lte(attendances.photoPurgeAt, now),
        or(ne(attendances.photoUrl, ""), isNotNull(attendances.checkOutPhotoUrl))
      )
    );

  for (const row of expiredAttendances) {
    await Promise.all([
      deletePhotoFromStorage(row.photoUrl),
      deletePhotoFromStorage(row.checkOutPhotoUrl),
    ]);
    await db
      .update(attendances)
      .set({
        photoUrl: "",
        checkOutPhotoUrl: null,
        photoPurgeAt: null,
      })
      .where(eq(attendances.id, row.id));
  }

  const expiredReports = await db
    .select({
      id: dailyReports.id,
      photoUrl: dailyReports.photoUrl,
    })
    .from(dailyReports)
    .where(
      and(
        isNotNull(dailyReports.photoPurgeAt),
        lte(dailyReports.photoPurgeAt, now),
        isNotNull(dailyReports.photoUrl)
      )
    );

  for (const row of expiredReports) {
    await deletePhotoFromStorage(row.photoUrl);
    await db
      .update(dailyReports)
      .set({
        photoUrl: null,
        photoPurgeAt: null,
      })
      .where(eq(dailyReports.id, row.id));
  }

  return {
    attendancesPurged: expiredAttendances.length,
    reportsPurged: expiredReports.length,
  };
}
