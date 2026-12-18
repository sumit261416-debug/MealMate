import { randomInt } from "node:crypto";
import type { OtpPurpose, Prisma } from "@prisma/client";
import { hashPassword, verifyPassword } from "./password.js";
import { prisma } from "./prisma.js";

export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 10;
/** Wait between two codes for the same target. */
export const OTP_RESEND_SECONDS = 30;
const MAX_ATTEMPTS = 5;
/** Codes per target per hour, so nobody can flood a phone or inbox. */
const MAX_PER_HOUR = 10;
/** Expired codes are kept this long, then removed. */
const KEEP_MS = 24 * 60 * 60 * 1000;

/** Seconds until a new code may be sent to this target; 0 if it can be sent now. */
export async function otpCooldown(purpose: OtpPurpose, target: string): Promise<number> {
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recent = await prisma.otpCode.findMany({
    where: { purpose, target, createdAt: { gt: hourAgo } },
    select: { createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  if (recent.length === 0) return 0;

  const sinceLast = (Date.now() - recent[0].createdAt.getTime()) / 1000;
  const wait = Math.ceil(OTP_RESEND_SECONDS - sinceLast);
  if (recent.length >= MAX_PER_HOUR) {
    const oldest = recent[recent.length - 1].createdAt.getTime();
    return Math.max(wait, Math.ceil((oldest + 60 * 60 * 1000 - Date.now()) / 1000));
  }
  return Math.max(wait, 0);
}

/** Makes a new code and returns it once; only its hash is stored. Older codes for the target stop working. */
export async function issueOtp(purpose: OtpPurpose, target: string, ttlMinutes = OTP_TTL_MINUTES): Promise<string> {
  await prisma.otpCode.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - KEEP_MS) } } });

  const code = String(randomInt(10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
  await prisma.otpCode.create({
    data: {
      purpose,
      target,
      codeHash: await hashPassword(code),
      attemptsLeft: MAX_ATTEMPTS,
      expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
    },
  });
  return code;
}

/**
 * Checks a code against the newest one for the target and spends an attempt.
 * Returns the code's id to pass to `consumeOtp`, or null if it is wrong, used or expired.
 */
export async function checkOtp(purpose: OtpPurpose, target: string, code: string): Promise<string | null> {
  const latest = await prisma.otpCode.findFirst({
    where: { purpose, target },
    orderBy: { createdAt: "desc" },
  });
  if (!latest) return null;

  // Spend an attempt before checking the code, so parallel guesses can't get past the limit.
  const spent = await prisma.otpCode.updateMany({
    where: { id: latest.id, usedAt: null, attemptsLeft: { gt: 0 }, expiresAt: { gt: new Date() } },
    data: { attemptsLeft: { decrement: 1 } },
  });
  if (spent.count === 0 || !(await verifyPassword(latest.codeHash, code))) return null;
  return latest.id;
}

/** Marks a checked code as used. False if it was used in the meantime. */
export async function consumeOtp(tx: Prisma.TransactionClient, id: string): Promise<boolean> {
  const used = await tx.otpCode.updateMany({ where: { id, usedAt: null }, data: { usedAt: new Date() } });
  return used.count === 1;
}
