import type { AdminPermission } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { ADMIN_SECTIONS, type AdminAccess, getAdminAccess } from "../lib/admin-access.js";
import { AppError, sendError } from "../lib/errors.js";

declare global {
  namespace Express {
    interface Request {
      adminAccess?: AdminAccess;
    }
  }
}

/** Lets super admins and employees into the admin API and notes what each can open. Runs after requireAuth. */
export async function loadAdminAccess(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.authUser;
    if (!user) {
      throw new AppError(401, "Authentication required", "UNAUTHENTICATED");
    }
    const access = await getAdminAccess(user.id, user.roles);
    if (!access) {
      throw new AppError(403, "Insufficient permissions", "FORBIDDEN");
    }
    req.adminAccess = access;
    next();
  } catch (error) {
    sendError(res, error);
  }
}

/** One section of the admin panel: super admins, and employees a super admin gave it to. */
export function requireAdminSection(section: AdminPermission) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.adminAccess?.permissions.includes(section)) {
      next();
      return;
    }
    sendError(
      res,
      new AppError(403, `You don't have access to ${ADMIN_SECTIONS[section]}. Ask a super admin for it.`, "FORBIDDEN"),
    );
  };
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.adminAccess?.superAdmin) {
    next();
    return;
  }
  sendError(res, new AppError(403, "Only a super admin can do this.", "FORBIDDEN"));
}
