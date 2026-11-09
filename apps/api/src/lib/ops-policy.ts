import { z } from "zod";
import { prisma } from "./prisma.js";

export const opsPolicySchema = z.object({
  cancellationCutoffMinutes: z.number().int().min(0).max(24 * 60),
  refundWindowHours: z.number().int().min(0).max(168),
  deliveryFeePaise: z.number().int().min(0).max(100_000),
  platformFeePaise: z.number().int().min(0).max(100_000),
  serviceRadiusMeters: z.number().int().min(100).max(20_000),
});

export type OpsPolicy = z.infer<typeof opsPolicySchema>;

/** Applies until an admin saves the policy from the admin panel. */
export const DEFAULT_OPS_POLICY: OpsPolicy = {
  cancellationCutoffMinutes: 60,
  refundWindowHours: 24,
  deliveryFeePaise: 500,
  platformFeePaise: 500,
  serviceRadiusMeters: 1000,
};

export async function getOpsPolicy(): Promise<OpsPolicy> {
  const row = await prisma.appSetting.findUnique({ where: { key: "ops_policy" } });
  return { ...DEFAULT_OPS_POLICY, ...opsPolicySchema.partial().parse(row?.value ?? {}) };
}
