import { headers } from "next/headers";

/**
 * Tells the API who is really calling, for its login limits and audit log.
 * The secret proves the address comes from this panel. Without one (local development) nothing is sent.
 */
export async function visitorHeaders(): Promise<Record<string, string>> {
  const secret = process.env.PANEL_SECRET;
  // The host adds the real address last; a visitor can fake the earlier ones.
  const ip = (await headers()).get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return secret && ip ? { "X-Panel-Secret": secret, "X-Client-IP": ip } : {};
}
