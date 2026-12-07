import { Router } from "express";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { openApiDocument } from "./spec.js";

/** Swagger UI at /docs and the raw document at /docs/openapi.json. */
export function createDocsRouter(): Router {
  const router = Router();
  // The app-wide policy upgrades requests to HTTPS, which Safari also does on localhost.
  router.use(helmet.contentSecurityPolicy({ directives: { upgradeInsecureRequests: null } }));
  router.get("/openapi.json", (_req, res) => {
    res.json(openApiDocument);
  });
  router.use(
    swaggerUi.serve,
    swaggerUi.setup(openApiDocument, {
      customSiteTitle: "MealMate API",
      swaggerOptions: { persistAuthorization: true, deepLinking: true, filter: true },
    }),
  );
  return router;
}
