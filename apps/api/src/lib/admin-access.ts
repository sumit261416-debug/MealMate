import type { AdminPermission, RoleName } from "@prisma/client";
import { prisma } from "./prisma.js";

/** Admin panel sections in menu order, with the names people see. */
export const ADMIN_SECTIONS: Record<AdminPermission, string> = {
  dashboard: "Dashboard",
  partners: "Partners",
  customers: "Customers",
  menus: "Menus",
  orders: "Orders",
  deliveries: "Deliveries",
  refunds: "Refunds",
  payments: "Payments",
  service_config: "Service config",
  support: "Support",
  app_content: "App content",
  audit: "Audit log",
};

export const ALL_PERMISSIONS = Object.keys(ADMIN_SECTIONS) as AdminPermission[];

export type AdminAccess = {
  /** The `admin` role: every section, and the only one that manages employees. */
  superAdmin: boolean;
  permissions: AdminPermission[];
};

/**
 * What a user can open in the admin panel, or null for no access. Read from the database on
 * every request, so a super admin's change applies to an employee's next click.
 */
export async function getAdminAccess(userId: string, roles: RoleName[]): Promise<AdminAccess | null> {
  if (roles.includes("admin")) return { superAdmin: true, permissions: ALL_PERMISSIONS };
  if (!roles.includes("employee")) return null;

  const rows = await prisma.employeePermission.findMany({ where: { userId }, select: { permission: true } });
  const granted = new Set(rows.map((row) => row.permission));
  return { superAdmin: false, permissions: ALL_PERMISSIONS.filter((permission) => granted.has(permission)) };
}
