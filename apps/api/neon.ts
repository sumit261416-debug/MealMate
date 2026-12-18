import { execFileSync } from "node:child_process";
import { readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { defineConfig } from "@neon/config/v1";
import { build } from "esbuild";

const require = createRequire(import.meta.url);

async function bundle(source: string) {
  const { outputFiles } = await build({
    entryPoints: [source],
    bundle: true,
    platform: "node",
    target: "node24",
    format: "esm",
    write: false,
    outfile: "index.mjs",
    // CommonJS packages expect these, and ES modules don't have them.
    banner: {
      js: `import { createRequire as __createRequire } from "node:module";
const require = __createRequire(import.meta.url), __filename = import.meta.filename, __dirname = import.meta.dirname;`,
    },
  });
  return outputFiles[0].contents;
}

/** Bundles the API, plus the files Prisma and argon2 load from disk while running. */
async function bundleApi({ source }: { source: string }) {
  const prisma = path.join(path.dirname(require.resolve("@prisma/client/package.json")), "../../.prisma/client");
  const argon2 = path.dirname(require.resolve("argon2"));
  // Neon Functions run on 64-bit ARM Linux.
  const argon2Binary = "prebuilds/linux-arm64/argon2.armv8.glibc.node";
  return {
    "index.mjs": await bundle(source),
    "schema.prisma": await readFile(path.join(prisma, "schema.prisma")),
    "query_compiler_bg.wasm": await readFile(path.join(prisma, "query_compiler_bg.wasm")),
    [argon2Binary]: await readFile(path.join(argon2, argon2Binary)),
  };
}

/** Every file in a folder, keyed by its place in the deployed function. */
async function folder(from: string, to = "") {
  const entries = await readdir(from, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
  return Object.fromEntries(
    await Promise.all(files.map(async (file) => [path.join(to, path.relative(from, file)), await readFile(file)])),
  );
}

/** Builds the admin panel and packs it with the function that runs it. */
async function bundleAdmin({ source }: { source: string }) {
  const web = path.join(import.meta.dirname, "../web");
  // The build cache misses changes to globals.css.
  await rm(path.join(web, ".next/cache"), { recursive: true, force: true });
  execFileSync("npm", ["run", "build"], { cwd: web, stdio: "inherit" });
  const server = await folder(path.join(web, ".next/standalone"));
  // The image optimizer: 19 MB, built for this computer, and switched off in next.config.ts.
  for (const file of Object.keys(server)) if (/^node_modules\/(sharp|@img)\//.test(file)) delete server[file];
  return {
    ...server,
    ...(await folder(path.join(web, ".next/static"), "apps/web/.next/static")),
    ...(await folder(path.join(web, "public"), "apps/web/public")),
    "index.mjs": await bundle(source),
  };
}

// Lets the API trust the visitor addresses the admin panel sends.
const PANEL_SECRET = { value: process.env.PANEL_SECRET, required: true } as const;

/** Sign-up and reset codes by email. Off until these are in .env.production.local. */
const optional = (name: string) => ({ value: process.env[name], required: false }) as const;
const MESSAGING = Object.fromEntries(
  [
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASS",
    "MAIL_FROM",
  ].map((name) => [name, optional(name)]),
);

/**
 * Razorpay keys and webhook secret, from .env.production.local. Without the two keys the live API
 * refuses new orders: the test checkout that takes no money never runs in production.
 */
const PAYMENTS = Object.fromEntries(
  ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"].map((name) => [name, optional(name)]),
);

/** Only needed once "Enhanced security for push notifications" is turned on in the Expo dashboard. */
const PUSH = { EXPO_ACCESS_TOKEN: optional("EXPO_ACCESS_TOKEN") };

/** Gemini reads dish photos for partners (free tier). Without a key, the AI Gateway below is used. */
const DISH_PHOTOS = { GEMINI_API_KEY: optional("GEMINI_API_KEY"), GEMINI_MODEL: optional("GEMINI_MODEL") };

export default defineConfig({
  // Declare your Neon services here
  auth: false,
  aiGateway: true, // Reads dish photos when there is no GEMINI_API_KEY; needs prepaid credits.
  buckets: {
    documents: {}, // Kitchen partners' licences and ID proofs. Private.
    downloads: { access: "public_read" }, // App files (APK) that anyone with the link can download.
    media: { access: "public_read" }, // Dish photos the apps show to everyone. Each upload gets a new key.
  },
  functions: {
    api: {
      name: "API",
      source: "./functions/api.ts",
      bundler: bundleApi,
      env: {
        NODE_ENV: "production",
        JWT_SECRET: { value: process.env.JWT_SECRET, required: true },
        PANEL_SECRET,
        ...MESSAGING,
        ...PAYMENTS,
        ...PUSH,
        ...DISH_PHOTOS,
      },
    },
    admin: { name: "Admin panel", source: "./functions/admin.ts", bundler: bundleAdmin, env: { PANEL_SECRET } },
    docs: { name: "API docs", source: "./functions/docs.ts" },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
