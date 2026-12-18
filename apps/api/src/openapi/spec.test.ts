import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createApp } from "../app.js";
import { openApiDocument, operations } from "./spec.js";

type Layer = {
  rawPath: string;
  route?: { path: string; stack: { method: string }[] };
  handle: { stack?: Layer[] };
};

/** "GET /v1/admin/orders/{id}" for every route in the app. */
function listRoutes(stack: Layer[], prefix = ""): string[] {
  return stack.flatMap(({ rawPath, route, handle }) => {
    if (!route) return handle.stack ? listRoutes(handle.stack, prefix + rawPath.replace(/\/$/, "")) : [];
    const path = (prefix + route.path).replace(/(.)\/$/, "$1").replace(/:(\w+)/g, "{$1}");
    return [...new Set(route.stack.map(({ method }) => `${method.toUpperCase()} ${path}`))];
  });
}

test("the document lists exactly the routes the API has", () => {
  const app = createApp({
    NODE_ENV: "test",
    PORT: 4000,
    DATABASE_URL: "unused",
    JWT_SECRET: "x".repeat(32),
    CORS_ORIGINS: "",
    DISH_PHOTO_MODEL: "unused",
    GEMINI_MODEL: "unused",
    corsOrigins: [],
  }) as unknown as { router: { stack: Layer[] } };
  assert.deepEqual(Object.keys(operations).sort(), listRoutes(app.router.stack).sort());
});

test("request examples are valid", () => {
  for (const [key, { body }] of Object.entries(operations)) {
    if (body) assert.ok(body[0].safeParse(body[1]).success, `Invalid example for ${key}`);
  }
});

test("docs/openapi.json is up to date", () => {
  const saved = readFileSync(new URL("../../../../docs/openapi.json", import.meta.url), "utf8");
  assert.deepEqual(JSON.parse(saved), JSON.parse(JSON.stringify(openApiDocument)), "Run: npm run openapi");
});
