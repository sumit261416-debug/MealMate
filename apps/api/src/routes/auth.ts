import { Prisma } from "@prisma/client";
import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { writeAuditLog } from "../lib/audit.js";
import { AppError, sendError } from "../lib/errors.js";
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
  phone: z.string().trim().regex(/^\+?\d{10,13}$/, "Enter a valid phone number"),
  password: z.string().min(8).max(200),
});

export const partnerSignupSchema = accountSchema.extend({
  businessName: z.string().trim().min(2).max(100),
});

export const forgotPasswordSchema = accountSchema.pick({ email: true });

export const resetPasswordSchema = accountSchema.pick({ email: true, password: true }).extend({
  code: z.string().trim().regex(/^\d{8}$/, "Enter the 8-digit code"),
});

const accountData = async (body: z.infer<typeof accountSchema>) => ({
  email: body.email,
  phone: body.phone,
  fullName: body.fullName,
  passwordHash: await hashPassword(body.password),
});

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
      const isAllowed = roles.includes("admin") || roles.includes("kitchen_partner") || roles.includes("customer");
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

      const audience = roles.includes("admin")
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
        action: roles.includes("admin") ? "admin.login" : roles.includes("kitchen_partner") ? "partner.login" : "customer.login",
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

  /** Self sign-up for the customer and partner apps. The role is always set here, never by the client. */
  function signupRoute(
    role: "customer" | "kitchen_partner",
    buildUser: (body: unknown) => Promise<Omit<Prisma.UserCreateInput, "roles">>,
  ) {
    return async (req: Request, res: Response) => {
      try {
        const user = await prisma.user.create({
          data: { ...(await buildUser(req.body)), roles: { create: { role } } },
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
          ip: req.ip,
        });

        res.status(201).json({
          accessToken,
          user: { id: user.id, email: user.email, fullName: user.fullName, roles: [role] },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          sendError(
            res,
            new AppError(409, "An account with this email or phone already exists. Sign in instead.", "ACCOUNT_EXISTS"),
          );
          return;
        }
        sendError(res, error);
      }
    };
  }

  router.post(
    "/customer/signup",
    signupLimiter,
    signupRoute("customer", (body) => accountData(accountSchema.parse(body))),
  );

  // The kitchen starts in `draft` and is submitted for admin review from the partner app.
  router.post(
    "/partner/signup",
    signupLimiter,
    signupRoute("kitchen_partner", async (raw) => {
      const body = partnerSignupSchema.parse(raw);
      return {
        ...(await accountData(body)),
        kitchenPartner: {
          create: { businessName: body.businessName, contactEmail: body.email, contactPhone: body.phone },
        },
      };
    }),
  );

  const resetLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many attempts. Try again in 15 minutes.", code: "RATE_LIMITED" },
  });

  // Same answer whether or not the email has an account.
  router.post("/partner/forgot-password", resetLimiter, async (req, res) => {
    try {
      await requestPasswordReset(forgotPasswordSchema.parse(req.body).email);
      res.json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/partner/reset-password", resetLimiter, async (req, res) => {
    try {
      const body = resetPasswordSchema.parse(req.body);
      const userId = await resetPassword(body.email, body.code, body.password);
      await writeAuditLog({
        actorId: userId,
        action: "partner.password_reset",
        entityType: "user",
        entityId: userId,
        ip: req.ip,
      });
      res.json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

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
      res.json({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        roles: user.roles.map((r) => r.role),
        partner: user.kitchenPartner ?? null,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
