import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { branches, users } from "@/db/schema";
import { setSessionCookie, verifyPassword } from "@/lib/auth";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Username wajib diisi."),
  password: z.string().min(1, "Password wajib diisi."),
});

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 10;
const MAX_TRACKED_KEYS = 2000;
const failedLoginStore = new Map<string, { count: number; resetAt: number }>();

function getClientIp(request: NextRequest): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function getRateLimitRemainingMs(key: string, now: number): number {
  const entry = failedLoginStore.get(key);
  if (!entry) return 0;
  if (entry.resetAt <= now) {
    failedLoginStore.delete(key);
    return 0;
  }
  return entry.count >= MAX_FAILED_ATTEMPTS ? entry.resetAt - now : 0;
}

function recordFailedAttempt(key: string, now: number): void {
  if (failedLoginStore.size >= MAX_TRACKED_KEYS) {
    for (const [k, v] of failedLoginStore) {
      if (v.resetAt <= now) failedLoginStore.delete(k);
    }
    if (failedLoginStore.size >= MAX_TRACKED_KEYS) {
      const oldestKey = failedLoginStore.keys().next().value;
      if (oldestKey) failedLoginStore.delete(oldestKey);
    }
  }
  const existing = failedLoginStore.get(key);
  if (!existing || existing.resetAt <= now) {
    failedLoginStore.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    existing.count += 1;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Input tidak valid." },
        { status: 400 }
      );
    }

    const { username, password } = parsed.data;
    const now = Date.now();
    const ipKey = `ip:${getClientIp(request)}`;
    const userKey = `user:${username.toLowerCase()}`;
    const blockedMs = Math.max(
      getRateLimitRemainingMs(ipKey, now),
      getRateLimitRemainingMs(userKey, now)
    );
    if (blockedMs > 0) {
      const waitMinutes = Math.max(1, Math.ceil(blockedMs / 60000));
      return NextResponse.json(
        {
          error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${waitMinutes} menit.`,
        },
        { status: 429 }
      );
    }

    const found = await db
      .select({
        id: users.id,
        username: users.username,
        passwordHash: users.passwordHash,
        fullName: users.fullName,
        role: users.role,
        branchId: users.branchId,
        isActive: users.isActive,
        branchName: branches.name,
      })
      .from(users)
      .leftJoin(branches, eq(users.branchId, branches.id))
      .where(eq(users.username, username))
      .limit(1);

    const user = found[0];
    if (!user) {
      recordFailedAttempt(ipKey, now);
      recordFailedAttempt(userKey, now);
      return NextResponse.json(
        { error: "Username atau password salah." },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      recordFailedAttempt(ipKey, now);
      recordFailedAttempt(userKey, now);
      return NextResponse.json(
        { error: "Username atau password salah." },
        { status: 401 }
      );
    }

    failedLoginStore.delete(userKey);

    if (!user.isActive) {
      return NextResponse.json(
        { error: "Akun Anda dinonaktifkan. Hubungi Admin." },
        { status: 403 }
      );
    }

    await setSessionCookie({
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      branchId: user.branchId,
    });

    return NextResponse.json({
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        branchId: user.branchId,
        branchName: user.branchName,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan pada server saat login." },
      { status: 500 }
    );
  }
}
