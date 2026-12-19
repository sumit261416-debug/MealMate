import type { PushApp } from "@prisma/client";
import type { AppConfig } from "../config.js";
import { prisma } from "./prisma.js";

/**
 * Push notifications through the Expo push service, which hands them to Apple (APNs) and Google (FCM).
 *
 * The apps register their Expo push token after sign-in (POST /v1/push/devices). Sending never fails the
 * request that caused it: an order still changes status if a notification can't go out.
 */

export type PushMessage = {
  title: string;
  body: string;
  /** Read by the app when the notification is tapped: `url` is the screen to open. Keep it small (< 4 KiB). */
  data?: Record<string, string>;
  /**
   * The recorded line a phone with voice alerts on plays instead of the usual sound, e.g. "Naya order aaya hai".
   * Works even when the app is closed: the sound files ship inside the apps, one Android channel per sound.
   */
  voice?: VoiceAlert;
  /** The full sentence the app reads aloud (text-to-speech) when the notification arrives while it is open. */
  speak?: string;
};

/** The Android channel the apps create for these notifications (high importance, with sound). */
export const PUSH_CHANNEL_ID = "orders";

/**
 * The recorded voice alerts bundled in the apps (`assets/sounds/<name>.wav`). Each has its own Android
 * channel, `voice_<name>`, because on Android the channel decides the sound. Changing a name or the sound
 * of an existing channel needs a new name: Android keeps a channel's sound once it is created.
 */
export const VOICE_ALERTS = {
  partner: ["new_order", "new_plan", "order_cancelled"],
  customer: ["order_accepted", "on_the_way", "delivered"],
} as const;
export type VoiceAlert = (typeof VOICE_ALERTS)[keyof typeof VOICE_ALERTS][number];

/** How one phone gets a message: its recorded voice alert if it turned voice alerts on, else the usual sound. */
export function deliveryFor(message: PushMessage, voiceAlerts: boolean) {
  const voice = voiceAlerts ? message.voice : undefined;
  const data: Record<string, string> = { ...message.data };
  if (voiceAlerts && message.speak) data.speak = message.speak;
  return voice
    ? { data, sound: `${voice}.wav`, channelId: `voice_${voice}` }
    : { data, sound: "default", channelId: PUSH_CHANNEL_ID };
}

type Ticket = { status: "ok"; id: string } | { status: "error"; message?: string; details?: { error?: string } };
type Receipt = { status: "ok" } | { status: "error"; message?: string; details?: { error?: string } };

type Settings = {
  sendUrl: string;
  receiptsUrl: string;
  accessToken?: string;
  /** How long to wait before asking Expo whether Apple / Google took the notifications. */
  receiptDelayMs: number;
  fetch: typeof fetch;
};

const settings: Settings = {
  sendUrl: "https://exp.host/--/api/v2/push/send",
  receiptsUrl: "https://exp.host/--/api/v2/push/getReceipts",
  receiptDelayMs: 15 * 60 * 1000,
  fetch: (input, init) => fetch(input, init),
};

export function configurePush(config: Pick<AppConfig, "EXPO_ACCESS_TOKEN" | "EXPO_PUSH_URL">, overrides: Partial<Settings> = {}) {
  if (config.EXPO_PUSH_URL) {
    settings.sendUrl = new URL("send", withSlash(config.EXPO_PUSH_URL)).toString();
    settings.receiptsUrl = new URL("getReceipts", withSlash(config.EXPO_PUSH_URL)).toString();
  }
  settings.accessToken = config.EXPO_ACCESS_TOKEN;
  Object.assign(settings, overrides);
}

const withSlash = (url: string) => (url.endsWith("/") ? url : `${url}/`);

export function isExpoPushToken(token: string): boolean {
  return /^Expo(nent)?PushToken\[[^\]\s]{10,}\]$/.test(token);
}

function headers(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    // Only needed once "Enhanced security for push notifications" is on in the Expo dashboard.
    ...(settings.accessToken ? { Authorization: `Bearer ${settings.accessToken}` } : {}),
  };
}

/** Phones that were uninstalled or signed out at Apple / Google: stop sending to them. */
async function forgetTokens(tokens: string[]): Promise<void> {
  if (tokens.length > 0) await prisma.pushDevice.deleteMany({ where: { token: { in: tokens } } });
}

/**
 * Sends one notification to every phone where these users are signed in to the given app.
 * Resolves to how many the push service accepted. Throws only if it couldn't be reached.
 */
export async function sendPush(userIds: string[], app: PushApp, message: PushMessage): Promise<number> {
  const devices = await prisma.pushDevice.findMany({
    where: { userId: { in: [...new Set(userIds)] }, app },
    select: { token: true, voiceAlerts: true },
  });
  if (devices.length === 0) return 0;

  const voiceOn = new Map(devices.map((device) => [device.token, device.voiceAlerts]));
  const tokens = devices.map((device) => device.token);
  const tickets = new Map<string, string>(); // ticket id → token, to check the receipts later
  let accepted = 0;
  // The push service takes at most 100 messages per request.
  for (let start = 0; start < tokens.length; start += 100) {
    const batch = tokens.slice(start, start + 100);
    const response = await settings.fetch(settings.sendUrl, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(
        batch.map((to) => ({
          to,
          title: message.title,
          body: message.body,
          ...deliveryFor(message, voiceOn.get(to) ?? false),
          priority: "high",
        })),
      ),
      signal: AbortSignal.timeout(10_000),
    });
    const result = (await response.json().catch(() => ({}))) as { data?: Ticket[]; errors?: unknown };
    if (!response.ok || !Array.isArray(result.data)) {
      console.error("Push service refused the request", response.status, JSON.stringify(result.errors ?? result));
      continue;
    }

    const gone: string[] = [];
    result.data.forEach((ticket, index) => {
      const token = batch[index]!;
      if (ticket.status === "ok") {
        accepted += 1;
        tickets.set(ticket.id, token);
      } else if (ticket.details?.error === "DeviceNotRegistered") {
        gone.push(token);
      } else {
        console.error("Push notification not sent", ticket.details?.error ?? "", ticket.message ?? "");
      }
    });
    await forgetTokens(gone);
  }

  if (tickets.size > 0) {
    setTimeout(() => void checkReceipts(tickets).catch((error) => console.error("Push receipts check failed", error)), settings.receiptDelayMs).unref();
  }
  return accepted;
}

/** Apple / Google answer later: a phone that no longer takes notifications shows up in the receipts. */
export async function checkReceipts(tickets: Map<string, string>): Promise<void> {
  const ids = [...tickets.keys()];
  const gone: string[] = [];
  for (let start = 0; start < ids.length; start += 1000) {
    const response = await settings.fetch(settings.receiptsUrl, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ ids: ids.slice(start, start + 1000) }),
      signal: AbortSignal.timeout(10_000),
    });
    const result = (await response.json().catch(() => ({}))) as { data?: Record<string, Receipt> };
    for (const [id, receipt] of Object.entries(result.data ?? {})) {
      if (receipt.status !== "error") continue;
      if (receipt.details?.error === "DeviceNotRegistered") gone.push(tickets.get(id)!);
      else console.error("Push notification not delivered", receipt.details?.error ?? "", receipt.message ?? "");
    }
  }
  await forgetTokens(gone.filter(Boolean));
}
