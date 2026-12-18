import { AdminPermission, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { ALL_PERMISSIONS } from "../../lib/admin-access.js";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { hashPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";

const permissions = z
  .array(z.nativeEnum(AdminPermission))
  .max(ALL_PERMISSIONS.length)
  .transform((list) => [...new Set(list)]);
const password = z.string().min(10, "Use at least 10 characters").max(200);
const phone = z.string().trim().regex(/^\+?\d{10,13}$/, "Enter a valid phone number");

export const createSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(255),
  phone: phone.optional(),
  password,
  permissions,
});

export const updateSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100).optional(),
    email: z.string().trim().toLowerCase().email().max(255).optional(),
    phone: phone.nullable().optional(),
    permissions: permissions.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), "Send at least one change");

export const passwordSchema = z.object({ password });

/** Employees only: never a super admin, a kitchen or a customer, whatever id is sent. */
const employeeWhere = { roles: { some: { role: "employee" }, none: { role: "admin" } } } satisfies Prisma.UserWhereInput;

const employeeSelect = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  isActive: true,
  createdAt: true,
  employeePermissions: { select: { permission: true } },
} satisfies Prisma.UserSelect;

type EmployeeRow = Prisma.UserGetPayload<{ select: typeof employeeSelect }>;

/** Latest sign-in per employee, from the audit log. */
async function lastSignIns(ids: string[]): Promise<Map<string, Date>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.auditLog.groupBy({
    by: ["entityId"],
    where: { entityType: "user", entityId: { in: ids }, action: "employee.login" },
    _max: { createdAt: true },
  });
  return new Map(rows.flatMap((row) => (row.entityId && row._max.createdAt ? [[row.entityId, row._max.createdAt]] : [])));
}

function present({ employeePermissions, ...user }: EmployeeRow, lastSignInAt: Date | null = null) {
  const granted = new Set(employeePermissions.map((row) => row.permission));
  return { ...user, permissions: ALL_PERMISSIONS.filter((permission) => granted.has(permission)), lastSignInAt };
}

const accountExists = () => new AppError(409, "An account with this email or phone already exists.", "ACCOUNT_EXISTS");

async function findEmployee(id: string) {
  const employee = await prisma.user.findFirst({ where: { id, ...employeeWhere }, select: employeeSelect });
  if (!employee) {
    throw new AppError(404, "Employee not found", "NOT_FOUND");
  }
  return employee;
}

export function createEmployeesRouter(): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    try {
      const rows = await prisma.user.findMany({
        where: employeeWhere,
        select: employeeSelect,
        orderBy: { createdAt: "desc" },
        take: 500,
      });
      const signIns = await lastSignIns(rows.map((row) => row.id));
      res.json(rows.map((row) => present(row, signIns.get(row.id) ?? null)));
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/", async (req, res) => {
    try {
      const body = createSchema.parse(req.body);
      const taken = await prisma.user.findFirst({
        where: { OR: [{ email: body.email }, ...(body.phone ? [{ phone: body.phone }] : [])] },
        select: { id: true },
      });
      if (taken) throw accountExists();

      const employee = await prisma.user.create({
        data: {
          email: body.email,
          phone: body.phone ?? null,
          fullName: body.fullName,
          passwordHash: await hashPassword(body.password),
          roles: { create: { role: "employee" } },
          employeePermissions: { create: body.permissions.map((permission) => ({ permission })) },
        },
        select: employeeSelect,
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "employee.create",
        entityType: "user",
        entityId: employee.id,
        metadata: { email: employee.email, permissions: body.permissions },
        ip: req.ip,
      });

      res.status(201).json(present(employee));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        sendError(res, accountExists());
        return;
      }
      sendError(res, error);
    }
  });

  // Changes apply at once: access is checked against the database on every request. Deactivating
  // signs the employee out everywhere for good; activating again means signing in again.
  router.patch("/:id", async (req, res) => {
    try {
      const body = updateSchema.parse(req.body);
      const existing = await findEmployee(req.params.id);

      const employee = await prisma.$transaction(async (tx) => {
        if (body.permissions) {
          await tx.employeePermission.deleteMany({ where: { userId: existing.id } });
          await tx.employeePermission.createMany({
            data: body.permissions.map((permission) => ({ userId: existing.id, permission })),
          });
        }
        return tx.user.update({
          where: { id: existing.id },
          data: {
            ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
            ...(body.email !== undefined ? { email: body.email } : {}),
            ...(body.phone !== undefined ? { phone: body.phone } : {}),
            ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
            ...(body.isActive === false && existing.isActive ? { passwordChangedAt: new Date() } : {}),
          },
          select: employeeSelect,
        });
      });

      const before = present(existing);
      const after = present(employee);
      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "employee.update",
        entityType: "user",
        entityId: employee.id,
        metadata: {
          changed: Object.keys(body).filter((key) => body[key as keyof typeof body] !== undefined),
          ...(body.permissions ? { permissionsBefore: before.permissions, permissions: after.permissions } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        },
        ip: req.ip,
      });

      const signIns = await lastSignIns([employee.id]);
      res.json(present(employee, signIns.get(employee.id) ?? null));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        sendError(res, accountExists());
        return;
      }
      sendError(res, error);
    }
  });

  // Sets a new password and signs the employee out everywhere. Tell them the new one in person.
  router.post("/:id/password", async (req, res) => {
    try {
      const body = passwordSchema.parse(req.body);
      const existing = await findEmployee(req.params.id);
      await prisma.user.update({
        where: { id: existing.id },
        data: { passwordHash: await hashPassword(body.password), passwordChangedAt: new Date() },
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "employee.password_set",
        entityType: "user",
        entityId: existing.id,
        ip: req.ip,
      });

      res.json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
