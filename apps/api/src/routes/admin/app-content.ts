import { Router } from "express";
import { writeAuditLog } from "../../lib/audit.js";
import {
  customerContentSchema,
  getCustomerContent,
  saveCustomerContent,
} from "../../lib/customer-content.js";
import { sendError } from "../../lib/errors.js";

export function createAppContentRouter(): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    try {
      res.json(await getCustomerContent());
    } catch (error) {
      sendError(res, error);
    }
  });

  router.put("/", async (req, res) => {
    try {
      const content = customerContentSchema.parse(req.body);
      const saved = await saveCustomerContent(content);

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "customer_content.update",
        entityType: "app_setting",
        entityId: saved.id,
        metadata: content,
        ip: req.ip,
      });

      res.json(content);
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
