import { Router } from "express";
import type { AppConfig } from "../../config.js";
import { loadAdminAccess, requireAdminSection as section, requireSuperAdmin } from "../../middleware/admin-access.js";
import { createRequireAuth } from "../../middleware/auth.js";
import { createDashboardRouter } from "./dashboard.js";
import { createPartnersRouter } from "./partners.js";
import { createCustomersRouter } from "./customers.js";
import { createMenusRouter } from "./menus.js";
import { createOrdersRouter } from "./orders.js";
import { createServiceConfigRouter } from "./service-config.js";
import { createSupportRouter } from "./support.js";
import { createAuditRouter } from "./audit.js";
import { createRefundsRouter } from "./refunds.js";
import { createDeliveriesRouter } from "./deliveries.js";
import { createPaymentsRouter } from "./payments.js";
import { createDocumentsRouter } from "./documents.js";
import { createAppContentRouter } from "./app-content.js";
import { createEmployeesRouter } from "./employees.js";

export function createAdminRouter(config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config);

  // Super admins get every section; employees only the ones a super admin gave them.
  router.use(requireAuth, loadAdminAccess);

  router.use("/dashboard", section("dashboard"), createDashboardRouter());
  router.use("/partners", section("partners"), createPartnersRouter(config));
  router.use("/documents", section("partners"), createDocumentsRouter(config));
  router.use("/customers", section("customers"), createCustomersRouter());
  router.use("/menus", section("menus"), createMenusRouter());
  router.use("/orders", section("orders"), createOrdersRouter(config));
  router.use("/service-config", section("service_config"), createServiceConfigRouter());
  router.use("/support", section("support"), createSupportRouter());
  router.use("/audit", section("audit"), createAuditRouter());
  router.use("/refunds", section("refunds"), createRefundsRouter(config));
  router.use("/deliveries", section("deliveries"), createDeliveriesRouter());
  router.use("/payments", section("payments"), createPaymentsRouter());
  router.use("/app-content", section("app_content"), createAppContentRouter());
  router.use("/employees", requireSuperAdmin, createEmployeesRouter());

  return router;
}
