import { once } from "node:events";
import http from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

// These describe one connection, not the message, so they must not be passed on.
const CONNECTION_HEADERS = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade"]);

/**
 * Neon calls a function with fetch(request), but Express and Next.js need a Node server.
 * They listen on a port inside the function, and this passes each request on to them.
 */
export async function forward(request: Request, port: number, extraHeaders: Record<string, string> = {}): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const forwarded = http.request({
    host: "127.0.0.1",
    port,
    method: request.method,
    path: pathname + search,
    headers: {
      ...Object.fromEntries([...request.headers].filter(([name]) => !CONNECTION_HEADERS.has(name))),
      ...extraHeaders,
    },
  });

  const answered = once(forwarded, "response") as Promise<[http.IncomingMessage]>;
  // A refused upload is answered before it is fully sent; that answer still counts.
  pipeline(request.body ? Readable.fromWeb(request.body as never) : Readable.from([]), forwarded).catch(() => {});
  const [response] = await answered;

  const headers = new Headers();
  for (let i = 0; i < response.rawHeaders.length; i += 2) {
    const name = response.rawHeaders[i];
    if (!CONNECTION_HEADERS.has(name.toLowerCase())) headers.append(name, response.rawHeaders[i + 1]);
  }
  const status = response.statusCode!;
  const empty = request.method === "HEAD" || status === 204 || status === 304;
  if (empty) response.resume();
  return new Response(empty ? null : (Readable.toWeb(response) as ReadableStream), { status, headers });
}
