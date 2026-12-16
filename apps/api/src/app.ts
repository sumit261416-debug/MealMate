import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Router } from "express";
import helmet from "helmet";
import type { AppConfig } from "./config.js";
import { createAdminRouter } from "./routes/admin/index.js";
import { createPartnerRouter } from "./routes/partner/index.js";
import { createCustomerRouter } from "./routes/customer/index.js";
import { createPaymentsRouter } from "./routes/payments.js";
import { createAuthRouter } from "./routes/auth.js";
import { createPushRouter } from "./routes/push.js";
import { configurePush } from "./lib/push.js";
import { LOCAL_MEDIA_PATH, publicFilesOnDisk, publicStorageRoot } from "./lib/storage.js";

export function createApp(config: AppConfig, docs?: Router) {
  const app = express();
  configurePush(config);
  // "Try it out" in the API docs calls the API from its own origin.
  const origins = docs ? [...config.corsOrigins, `http://localhost:${config.PORT}`] : config.corsOrigins;

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(helmet());
  // Payment pages, gateway callbacks and webhooks: before CORS and the JSON parser, because the
  // gateway posts forms from its own origin and signs the raw webhook body.
  app.use("/v1/payments", createPaymentsRouter(config));
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || origins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error("Not allowed by CORS"));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  if (docs) app.use("/docs", docs);

  // Dish photos kept on this disk (development). In Neon they come straight from the public bucket.
  if (publicFilesOnDisk) {
    app.use(
      LOCAL_MEDIA_PATH,
      express.static(publicStorageRoot(), {
        index: false,
        dotfiles: "deny",
        immutable: true,
        maxAge: "365d",
        setHeaders(res) {
          // The admin panel shows them from another origin.
          res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        },
      }),
    );
  }

  app.use("/v1/auth", createAuthRouter(config));
  app.use("/v1/push", createPushRouter(config));
  app.use("/v1/admin", createAdminRouter(config));
  app.use("/v1/partner", createPartnerRouter(config));
  app.use("/v1/customer", createCustomerRouter(config));

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found", code: "NOT_FOUND" });
  });

  return app;
}
