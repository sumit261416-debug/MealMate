/** Admin panel sections in menu order. `permission` matches the API's AdminPermission. */
export const ADMIN_SECTIONS = [
  { permission: "dashboard", href: "/admin", label: "Dashboard", hint: "Ops overview" },
  { permission: "partners", href: "/admin/partners", label: "Partners", hint: "Kitchen review" },
  { permission: "customers", href: "/admin/customers", label: "Customers", hint: "Accounts" },
  { permission: "menus", href: "/admin/menus", label: "Menus", hint: "Publish control" },
  { permission: "orders", href: "/admin/orders", label: "Orders", hint: "Fulfilment" },
  { permission: "deliveries", href: "/admin/deliveries", label: "Deliveries", hint: "Manual assign" },
  { permission: "refunds", href: "/admin/refunds", label: "Refunds", hint: "Approve queue" },
  { permission: "payments", href: "/admin/payments", label: "Payments", hint: "Reconcile" },
  { permission: "service_config", href: "/admin/service-config", label: "Service config", hint: "Cities, areas & slots" },
  { permission: "support", href: "/admin/support", label: "Support", hint: "Tickets" },
  { permission: "app_content", href: "/admin/app-content", label: "App content", hint: "Customer info pages" },
  { permission: "audit", href: "/admin/audit", label: "Audit log", hint: "Trail" },
] as const;

export type AdminSection = (typeof ADMIN_SECTIONS)[number];
export type AdminPermission = AdminSection["permission"];

/** From `GET /v1/auth/me`. A super admin has every section; an employee only the ones given to them. */
export type AdminAccess = { superAdmin: boolean; permissions: AdminPermission[] };

/** Only super admins manage employees. */
export const EMPLOYEES_HREF = "/admin/employees";

const within = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

export function sectionOf(pathname: string): AdminSection | undefined {
  if (pathname === "/admin") return ADMIN_SECTIONS[0];
  return ADMIN_SECTIONS.find((section) => section.href !== "/admin" && within(pathname, section.href));
}

/** Whether these pages can be opened. The API checks the same on every request. */
export function canOpen(access: AdminAccess, pathname: string): boolean {
  if (within(pathname, EMPLOYEES_HREF)) return access.superAdmin;
  const section = sectionOf(pathname);
  return section ? access.permissions.includes(section.permission) : true;
}
