import type { Prisma } from "@prisma/client";
import { AppError } from "./errors.js";
import { codesByEmail, sendCodeEmail } from "./email.js";
import { checkOtp, consumeOtp, issueOtp, otpCooldown } from "./otp.js";
import { hashPassword } from "./password.js";
import { prisma } from "./prisma.js";

/**
 * Password reset: the app asks for a code, which goes to the account's email. If it can't be
 * sent, the request lands in the admin support queue: an admin calls the registered number,
 * confirms it is them and reads out a code instead.
 */
export const RESET_CODE_TTL_MINUTES = 30;

/** Which app the request comes from. Each app resets only its own accounts. */
export type ResetAudience = "partner" | "customer";

export const RESET_TICKET_SUBJECT: Record<ResetAudience, string> = {
  partner: "Partner password reset",
  customer: "Customer password reset",
};

/** Admin logins can never be reset this way, even if they also own a kitchen or order food. */
const RESETTABLE: Record<ResetAudience, Prisma.UserWhereInput> = {
  partner: {
    isActive: true,
    kitchenPartner: { isNot: null },
    roles: { some: { role: "kitchen_partner" }, none: { role: "admin" } },
  },
  customer: {
    isActive: true,
    roles: { some: { role: "customer" }, none: { role: { in: ["admin", "kitchen_partner"] } } },
  },
};

type ResetUser = {
  id: string;
  email: string | null;
  fullName: string | null;
  kitchenPartner: { businessName: string } | null;
};

/** Sends a reset code. Silent for unknown emails and while a recent code is still waiting. */
export async function requestPasswordReset(audience: ResetAudience, email: string): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { ...RESETTABLE[audience], email },
    select: { id: true, email: true, fullName: true, kitchenPartner: { select: { businessName: true } } },
  });
  if (!user) return;

  if (!codesByEmail()) {
    await openResetTicket(audience, user, "Codes can't be sent by email yet.");
    return;
  }
  if ((await otpCooldown("password_reset", user.id)) > 0) return;

  const code = await issueOtp("password_reset", user.id);
  try {
    await sendCodeEmail({ to: email, code, purpose: "password_reset", app: audience, name: user.fullName });
  } catch (error) {
    console.error("Reset code email failed:", error);
    await openResetTicket(audience, user, "The code could not be sent by email.");
  }
}

/** Puts the request in the admin support queue, once per open request. */
async function openResetTicket(audience: ResetAudience, user: ResetUser, why: string): Promise<void> {
  const subject = RESET_TICKET_SUBJECT[audience];
  const open = await prisma.supportTicket.count({
    where: { requesterId: user.id, subject, status: { in: ["open", "in_progress"] } },
  });
  if (open > 0) return;

  const body =
    audience === "partner"
      ? `${user.kitchenPartner!.businessName} forgot their partner app password. ${why} Open the kitchen under Partners, call the registered number to confirm it is them, then create a reset code.`
      : `${user.fullName ?? user.email} forgot their customer app password. ${why} Search ${user.email} under Customers, call the registered number to confirm it is them, then create a reset code.`;

  await prisma.supportTicket.create({
    data: { requesterId: user.id, subject, body, priority: "high" },
  });
}

/** For admins, to read out on a call. Returns the code once; it replaces any code sent before. */
export async function createResetCode(audience: ResetAudience, userId: string): Promise<string> {
  const user = await prisma.user.findFirst({ where: { ...RESETTABLE[audience], id: userId }, select: { id: true } });
  if (!user) {
    throw new AppError(400, "This account's password cannot be reset with a code", "INVALID_STATE");
  }
  return issueOtp("password_reset", userId, RESET_CODE_TTL_MINUTES);
}

/** Sets the new password, signs out every existing session and closes the support request. */
export async function resetPassword(
  audience: ResetAudience,
  email: string,
  code: string,
  password: string,
): Promise<string> {
  const invalid = new AppError(400, "This code is wrong or has expired. Check it or ask for a new one.", "INVALID_RESET_CODE");

  const user = await prisma.user.findFirst({ where: { ...RESETTABLE[audience], email }, select: { id: true } });
  if (!user) throw invalid;
  const userId = user.id;

  const codeId = await checkOtp("password_reset", userId, code);
  if (!codeId) throw invalid;

  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    if (!(await consumeOtp(tx, codeId))) throw invalid;
    await tx.user.update({
      where: { id: userId },
      // Whole seconds, like a token's issue time, so signing in right after the reset works.
      data: { passwordHash, passwordChangedAt: new Date(Math.floor(Date.now() / 1000) * 1000) },
    });
    await tx.supportTicket.updateMany({
      where: {
        requesterId: userId,
        subject: RESET_TICKET_SUBJECT[audience],
        status: { in: ["open", "in_progress"] },
      },
      data: { status: "resolved" },
    });
  });
  return userId;
}
