import { timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { functionBaseUrl } from "@neon/env";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { forward } from "./forward.js";

// The API as a Neon Function. Only the API docs call it from a browser:
// the admin panel uses its own server, and the apps send no origin.
const app = createApp({ ...loadConfig(), corsOrigins: [functionBaseUrl("docs")] });
const server = http.createServer(app).listen(0, "127.0.0.1");
const listening = once(server, "listening");

const panelSecret = Buffer.from(process.env.PANEL_SECRET!);

/** The admin panel calls from its own server and says which visitor it is calling for. */
function visitorIp(request: Request): string | null {
  const secret = Buffer.from(request.headers.get("x-panel-secret") ?? "");
  const fromPanel = secret.length === panelSecret.length && timingSafeEqual(secret, panelSecret);
  return fromPanel ? request.headers.get("x-client-ip") : null;
}

export default {
  async fetch(request: Request): Promise<Response> {
    await listening;
    const ip = visitorIp(request);
    return forward(request, (server.address() as AddressInfo).port, ip ? { "x-forwarded-for": ip } : {});
  },
};
