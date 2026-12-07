import { randomInt } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { AppError } from "./errors.js";
import { hashPassword, verifyPassword } from "./password.js";
import { prisma } from "./prisma.js";

/**
 * Partner password reset without an SMS/email provider: the partner asks from the app, an admin
 * calls the registered number to confirm it is them and reads out a one-time code.
 */
export const RESET_CODE_TTL_MINUTES = 30;
export const RESET_TICKET_SUBJECT = "Partner password reset";
const MAX_ATTEMPTS = 5;

/** Admin logins can never be reset this way, even if they also own a kitchen. */
const RESETTABLE: Prisma.UserWhereInput = {
  isActive: true,
  kitchenPartner: { isNot: null },
  roles: { some: { role: "kitchen_partner" }, none: { role: "admin" } },
};

/** Puts the request in the admin support queue. Silent for unknown emails, and once per open request. */
export async function requestPasswordReset(email: string): Promise<void> {
  const user = await prisma.user.findFirst({
    where: {
      ...RESETTABLE,
      email,
      supportTickets: { none: { subject: RESET_TICKET_SUBJECT, status: { in: ["open", "in_progress"] } } },
    },
    select: { id: true, kitchenPartner: { select: { businessName: true } } },
  });
  if (!user) return;

  await prisma.supportTicket.create({
    data: {
      requesterId: user.id,
      subject: RESET_TICKET_SUBJECT,
      body: `${user.kitchenPartner!.businessName} forgot their partner app password. Open the kitchen under Partners, call the registered number to confirm it is them, then create a reset code.`,
      priority: "high",
    },
  });
}

/** Returns the code once; only its hash is stored. A new code replaces the previous one. */
export async function createResetCode(userId: string): Promise<string> {
  const user = await prisma.user.findFirst({ where: { ...RESETTABLE, id: userId }, select: { id: true } });
  if (!user) {
    throw new AppError(400, "This account's password cannot be reset with a code", "INVALID_STATE");
  }

  const code = String(randomInt(100_000_000)).padStart(8, "0");
  const data = {
    codeHash: await hashPassword(code),
    attemptsLeft: MAX_ATTEMPTS,
    expiresAt: new Date(Date.now() + RESET_CODE_TTL_MINUTES * 60_000),
  };
  await prisma.passwordReset.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return code;
}

/** Sets the new password, signs out every existing session and closes the support request. */
export async function resetPassword(email: string, code: string, password: string): Promise<string> {
  const invalid = new AppError(400, "This code is wrong or has expired. Check it or ask for a new one.", "INVALID_RESET_CODE");

  const user = await prisma.user.findFirst({ where: { ...RESETTABLE, email }, select: { id: true } });
  if (!user) throw invalid;
  const userId = user.id;

  // Spend an attempt before checking the code, so parallel guesses can't get past the limit.
  const spent = await prisma.passwordReset.updateMany({
    where: { userId, attemptsLeft: { gt: 0 }, expiresAt: { gt: new Date() } },
    data: { attemptsLeft: { decrement: 1 } },
  });
  const reset = spent.count ? await prisma.passwordReset.findUnique({ where: { userId } }) : null;
  if (!reset || !(await verifyPassword(reset.codeHash, code))) throw invalid;

  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const used = await tx.passwordReset.deleteMany({ where: { userId, codeHash: reset.codeHash } });
    if (used.count === 0) throw invalid;
    await tx.user.update({
      where: { id: userId },
      // Whole seconds, like a token's issue time, so signing in right after the reset works.
      data: { passwordHash, passwordChangedAt: new Date(Math.floor(Date.now() / 1000) * 1000) },
    });
    await tx.supportTicket.updateMany({
      where: { requesterId: userId, subject: RESET_TICKET_SUBJECT, status: { in: ["open", "in_progress"] } },
      data: { status: "resolved" },
    });
  });
  return userId;
}
