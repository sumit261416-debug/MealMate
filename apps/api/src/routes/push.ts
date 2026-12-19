import { Router } from "express";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { AppError, sendError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { isExpoPushToken } from "../lib/push.js";
import { createRequireAuth } from "../middleware/auth.js";

export const registerSchema = z.object({
  token: z.string().max(200).refine(isExpoPushToken, "Not an Expo push token"),
  app: z.enum(["customer", "partner"]),
  platform: z.enum(["ios", "android"]),
  /** Spoken alerts (recorded voice when closed, text-to-speech when open). Older apps don't send it: off. */
  voiceAlerts: z.boolean().optional(),
});

export const unregisterSchema = z.object({
  token: z.string().max(200),
});

/** Which role may get each app's notifications. */
const APP_ROLE = { customer: "customer", partner: "kitchen_partner" } as const;

export function createPushRouter(config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config);

  /** The app calls this after sign-in (and on every launch) with its Expo push token. */
  router.post("/devices", requireAuth, async (req, res) => {
    try {
      const body = registerSchema.parse(req.body);
      const user = req.authUser!;
      if (!user.roles.includes(APP_ROLE[body.app])) {
        throw new AppError(403, `This account can't use the ${body.app} app`, "FORBIDDEN");
      }
      // A phone has one token per app; whoever signed in last on it gets its notifications.
      await prisma.pushDevice.upsert({
        where: { token: body.token },
        create: { token: body.token, userId: user.id, app: body.app, platform: body.platform, voiceAlerts: body.voiceAlerts ?? false },
        update: { userId: user.id, app: body.app, platform: body.platform, voiceAlerts: body.voiceAlerts ?? false },
      });
      res.status(201).json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  /** The app calls this when signing out, so the phone stops getting this account's notifications. */
  router.delete("/devices", requireAuth, async (req, res) => {
    try {
      const body = unregisterSchema.parse(req.body);
      await prisma.pushDevice.deleteMany({ where: { token: body.token, userId: req.authUser!.id } });
      res.json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
