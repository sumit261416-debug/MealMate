import { createRequire } from "node:module";
import net from "node:net";
import { setTimeout } from "node:timers/promises";
import { functionBaseUrl } from "@neon/env";
import { forward } from "./forward.js";

// The admin panel (apps/web) as a Neon Function. neon.ts puts its Next.js build next to this file.
const PORT = 3000;
Object.assign(process.env, { API_BASE_URL: functionBaseUrl("api"), HOSTNAME: "127.0.0.1", PORT: String(PORT) });
const load = createRequire(import.meta.url);
load("./apps/web/server.js");

/** Next.js doesn't say when it has started, so try the port until it answers. */
async function started(): Promise<void> {
  for (;;) {
    const socket = net.connect(PORT, "127.0.0.1");
    const open = await new Promise((resolve) =>
      socket.once("connect", () => resolve(true)).once("error", () => resolve(false)),
    );
    socket.destroy();
    if (open) return;
    await setTimeout(20);
  }
}
const ready = started();

export default {
  async fetch(request: Request): Promise<Response> {
    await ready;
    return forward(request, PORT);
  },
};
