import { Prisma } from "@prisma/client";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { getAdminAccess } from "../lib/admin-access.js";
import { writeAuditLog } from "../lib/audit.js";
import { AppError, sendError } from "../lib/errors.js";
import { codesByEmail, sendCodeEmail } from "../lib/email.js";
import { checkOtp, consumeOtp, issueOtp, OTP_RESEND_SECONDS, OTP_TTL_MINUTES, otpCooldown } from "../lib/otp.js";
import { requestPasswordReset, resetPassword } from "../lib/password-reset.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { prisma } from "../lib/prisma.js";
import { signAccessToken } from "../lib/tokens.js";
import { createRequireAuth } from "../middleware/auth.js";

const SESSION_TTL = "30d";

export const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(200),
});

export const accountSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(255),
  // Indian mobiles only, stored as the bare 10 digits. A +91, 91 or 0 in front, spaces and dashes are allowed.
  phone: z
    .string()
    .trim()
    .regex(/^(?:\+?91|0)?[\s-]*[6-9](?:[\s-]*\d){9}$/, "Enter a valid 10-digit Indian mobile number")
    .transform((value) => value.replace(/\D/g, "").slice(-10)),
  password: z.string().min(8).max(200),
});

export const partnerAccountSchema = accountSchema.extend({
  businessName: z.string().trim().min(2).max(100),
});

const otpCode = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit OTP");

/** The code `POST /auth/{app}/signup/otp` emailed. Needed whenever that request sent one. */
const signupCode = { code: otpCode.optional() };

export const customerSignupSchema = accountSchema.extend(signupCode);

export const partnerSignupSchema = partnerAccountSchema.extend(signupCode);

export const forgotPasswordSchema = accountSchema.pick({ email: true });

export const resetPasswordSchema = accountSchema.pick({ email: true, password: true }).extend({ code: otpCode });

type Account = z.infer<typeof accountSchema> & { businessName?: string };

/** The new user; a kitchen partner also gets a draft kitchen. */
const userData = async (body: Account) => ({
  email: body.email,
  phone: body.phone,
  fullName: body.fullName,
  passwordHash: await hashPassword(body.password),
  ...(body.businessName
    ? { kitchenPartner: { create: { businessName: body.businessName, contactEmail: body.email, contactPhone: body.phone } } }
    : {}),
});

const accountExists = () =>
  new AppError(409, "An account with this email or phone already exists. Sign in instead.", "ACCOUNT_EXISTS");

/** Each app signs up its own kind of account. The role is always set here, never by the client. */
const SIGNUP = {
  customer: { role: "customer", details: accountSchema, schema: customerSignupSchema },
  partner: { role: "kitchen_partner", details: partnerAccountSchema, schema: partnerSignupSchema },
} as const;

export function createAuthRouter(config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config);

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many login attempts", code: "RATE_LIMITED" },
  });

  router.post("/login", loginLimiter, async (req, res) => {
    try {
      const body = loginSchema.parse(req.body);
      const user = await prisma.user.findUnique({
        where: { email: body.email.toLowerCase() },
        include: { roles: true },
      });

      // Generic failure — avoid account enumeration
      const invalid = new AppError(401, "Invalid email or password", "INVALID_CREDENTIALS");

      if (!user?.passwordHash || !user.isActive) {
        throw invalid;
      }

      const passwordOk = await verifyPassword(user.passwordHash, body.password);
      if (!passwordOk) {
        throw invalid;
      }

      const roles = user.roles.map((r) => r.role);
      const isStaff = roles.includes("admin") || roles.includes("employee");
      const isAllowed = isStaff || roles.includes("kitchen_partner") || roles.includes("customer");
      if (!isAllowed) {
        throw invalid;
      }

      let partnerInfo = null;
      if (roles.includes("kitchen_partner")) {
        const partner = await prisma.kitchenPartner.findUnique({
          where: { userId: user.id },
          select: { id: true, businessName: true, status: true },
        });
        if (!partner) {
          throw new AppError(403, "No kitchen partner profile found for this account", "NO_PARTNER_PROFILE");
        }
        if (partner.status === "suspended") {
          throw new AppError(403, "Your kitchen partner account is currently suspended. Please contact operations support.", "ACCOUNT_SUSPENDED");
        }
        partnerInfo = partner;
      }

      const audience = isStaff
        ? "mealmate-admin"
        : roles.includes("kitchen_partner")
        ? "mealmate-partner"
        : "mealmate-customer";

      const accessToken = await signAccessToken(
        { sub: user.id, roles, email: user.email },
        config.JWT_SECRET,
        SESSION_TTL,
        audience,
      );

      await writeAuditLog({
        actorId: user.id,
        action: roles.includes("admin")
          ? "admin.login"
          : roles.includes("employee")
          ? "employee.login"
          : roles.includes("kitchen_partner")
          ? "partner.login"
          : "customer.login",
        entityType: "user",
        entityId: user.id,
        ip: req.ip,
      });

      res.json({
        accessToken,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          roles,
        },
        partner: partnerInfo,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  const signupLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many sign-up attempts", code: "RATE_LIMITED" },
  });

  const otpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many OTP requests. Try again in 15 minutes.", code: "RATE_LIMITED" },
  });

  for (const audience of ["customer", "partner"] as const) {
    const { role, details, schema } = SIGNUP[audience];

    // Step 1: checks the details, then emails a code. `codeSent: false`: sign up without one.
    router.post(`/${audience}/signup/otp`, otpLimiter, async (req, res) => {
      try {
        const account = details.parse(req.body);
        const taken = await prisma.user.findFirst({
          where: { OR: [{ email: account.email }, { phone: account.phone }] },
          select: { id: true },
        });
        if (taken) throw accountExists();

        const sent = { expiresInMinutes: OTP_TTL_MINUTES, resendInSeconds: OTP_RESEND_SECONDS };
        if (!codesByEmail()) {
          res.json({ codeSent: false, ...sent });
          return;
        }

        const wait = await otpCooldown("signup", account.email);
        if (wait > 0) {
          throw new AppError(429, `Wait ${wait} seconds before asking for a new OTP.`, "OTP_COOLDOWN");
        }

        const code = await issueOtp("signup", account.email);
        try {
          await sendCodeEmail({ to: account.email, code, purpose: "signup", app: audience, name: account.fullName });
        } catch (error) {
          console.error("Sign-up code email failed:", error);
          throw new AppError(502, "We couldn't send an email to this address. Check it and try again.", "OTP_NOT_SENT");
        }

        res.json({ codeSent: true, ...sent });
      } catch (error) {
        sendError(res, error);
      }
    });

    // Step 2: creates the account once the code matches. A kitchen starts in `draft` and is
    // submitted for admin review from the partner app.
    router.post(`/${audience}/signup`, signupLimiter, async (req, res) => {
      try {
        const body: Account & z.infer<typeof schema> = schema.parse(req.body);

        let codeId: string | null = null;
        if (codesByEmail()) {
          if (!body.code) throw new AppError(400, "Enter the OTP we sent to your email", "OTP_REQUIRED");
          codeId = await checkOtp("signup", body.email, body.code);
          if (!codeId) {
            throw new AppError(400, "This OTP is wrong or has expired. Check it or ask for a new one.", "INVALID_OTP");
          }
        }

        const data = await userData(body);
        const user = await prisma.$transaction(async (tx) => {
          if (codeId && !(await consumeOtp(tx, codeId))) {
            throw new AppError(400, "This OTP was already used. Ask for a new one.", "INVALID_OTP");
          }
          return tx.user.create({ data: { ...data, roles: { create: { role } } } });
        });

        const accessToken = await signAccessToken(
          { sub: user.id, roles: [role], email: user.email },
          config.JWT_SECRET,
          SESSION_TTL,
          role === "customer" ? "mealmate-customer" : "mealmate-partner",
        );

        await writeAuditLog({
          actorId: user.id,
          action: role === "customer" ? "customer.signup" : "partner.signup",
          entityType: "user",
          entityId: user.id,
          metadata: { verified: codeId !== null },
          ip: req.ip,
        });

        res.status(201).json({
          accessToken,
          user: { id: user.id, email: user.email, fullName: user.fullName, roles: [role] },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          sendError(res, accountExists());
          return;
        }
        sendError(res, error);
      }
    });
  }

  const resetLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many attempts. Try again in 15 minutes.", code: "RATE_LIMITED" },
  });

  // Each app resets only its own accounts: /partner/... for kitchens, /customer/... for customers.
  for (const audience of ["partner", "customer"] as const) {
    // Emails a code. Same answer whether or not the email has an account.
    router.post(`/${audience}/forgot-password`, resetLimiter, async (req, res) => {
      try {
        await requestPasswordReset(audience, forgotPasswordSchema.parse(req.body).email);
        res.json({ success: true, expiresInMinutes: OTP_TTL_MINUTES, resendInSeconds: OTP_RESEND_SECONDS });
      } catch (error) {
        sendError(res, error);
      }
    });

    router.post(`/${audience}/reset-password`, resetLimiter, async (req, res) => {
      try {
        const body = resetPasswordSchema.parse(req.body);
        const userId = await resetPassword(audience, body.email, body.code, body.password);
        await writeAuditLog({
          actorId: userId,
          action: `${audience}.password_reset`,
          entityType: "user",
          entityId: userId,
          ip: req.ip,
        });
        res.json({ success: true });
      } catch (error) {
        sendError(res, error);
      }
    });
  }

  router.get("/me", requireAuth, async (req, res) => {
    try {
      const user = await prisma.user.findUnique({
        where: { id: req.authUser!.id },
        include: {
          roles: true,
          kitchenPartner: {
            select: { id: true, businessName: true, status: true },
          },
        },
      });
      if (!user) {
        throw new AppError(401, "Authentication required", "UNAUTHENTICATED");
      }
      const roles = user.roles.map((r) => r.role);
      res.json({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        roles,
        partner: user.kitchenPartner ?? null,
        // What the admin panel shows: null unless a super admin or an employee.
        adminAccess: await getAdminAccess(user.id, roles),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
