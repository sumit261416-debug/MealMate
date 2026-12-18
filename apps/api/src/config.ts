import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  ADMIN_BOOTSTRAP_EMAIL: z.string().email().optional(),
  ADMIN_BOOTSTRAP_PASSWORD: z.string().min(12).optional(),
  // Razorpay (Dashboard → Account & Settings → API Keys / Webhooks). Without keys, development
  // uses a test checkout that takes no money, and production refuses new orders.
  RAZORPAY_KEY_ID: z.string().min(1).optional(),
  RAZORPAY_KEY_SECRET: z.string().min(1).optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(1).optional(),
  // Push notifications go through Expo's push service. The access token is only needed once
  // "Enhanced security for push notifications" is turned on in the Expo dashboard.
  EXPO_ACCESS_TOKEN: z.string().min(1).optional(),
  // Another push service base URL, e.g. a local stand-in while testing. Defaults to Expo's.
  EXPO_PUSH_URL: z.string().url().optional(),
  // Reads dish photos so partners don't type every detail. Gemini's free tier comes first: a key
  // from Google AI Studio or Google Cloud (API: generativelanguage.googleapis.com).
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  // Otherwise the Neon AI Gateway (neon.ts → aiGateway; needs prepaid credits). Neon sets both on
  // its functions; locally: `neon env pull -s ai-gateway`.
  NEON_AI_GATEWAY_BASE_URL: z.string().url().optional(),
  NEON_AI_GATEWAY_TOKEN: z.string().min(1).optional(),
  // A gateway model that takes images (GET <gateway>/v1/models); the catalog changes over time.
  DISH_PHOTO_MODEL: z.string().min(1).default("llama-4-maverick"),
});

export type AppConfig = z.infer<typeof envSchema> & {
  corsOrigins: string[];
};

export function loadConfig(): AppConfig {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return {
    ...parsed.data,
    corsOrigins: parsed.data.CORS_ORIGINS.split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  };
}
