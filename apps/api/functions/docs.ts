import { gzipSync } from "node:zlib";
import { functionBaseUrl } from "@neon/env";
import document from "../../../docs/openapi.json";

// Public copy of the API docs, hosted as a Neon Function. "Try it out" calls the online API.
// Swagger UI comes from a CDN because this traffic counts toward the database's monthly limit.
const CDN = "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.36.0";

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MealMate API</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="${CDN}/swagger-ui.css" integrity="sha384-z/AtSaOHGn5MJ5auAHXUypohywlIWLBZo1jeGmhdpVIbCnFhxAH92cwdV41oyINc" crossorigin="anonymous">
<style>body { margin: 0 }</style>
</head>
<body>
<div id="docs"></div>
<script src="${CDN}/swagger-ui-bundle.js" integrity="sha384-fUpRgC19yPykTqzdrUbdAg8NTiu16NEKf9U12J+IJWCg8/1mEI8f2+PEIz60Wyd+" crossorigin="anonymous"></script>
<script>
SwaggerUIBundle({ url: "/openapi.json", dom_id: "#docs", deepLinking: true, filter: true });
</script>
</body>
</html>
`;

const servers = [{ url: functionBaseUrl("api"), description: "Online, real data" }];
const files: Record<string, { type: string; body: string }> = {
  "/": { type: "text/html; charset=utf-8", body: page },
  "/openapi.json": { type: "application/json; charset=utf-8", body: JSON.stringify({ ...document, servers }) },
};
const zipped = Object.fromEntries(Object.entries(files).map(([path, file]) => [path, gzipSync(file.body)]));

export default {
  fetch(request: Request): Response {
    const { pathname } = new URL(request.url);
    const file = Object.hasOwn(files, pathname) ? files[pathname] : undefined;
    if (!file) return new Response("Not found", { status: 404 });
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }

    const headers = new Headers({
      "Content-Type": file.type,
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
      // Lets Postman and other web tools import the document by its URL.
      "Access-Control-Allow-Origin": "*",
      Vary: "Accept-Encoding",
    });
    const gzip = request.headers.get("accept-encoding")?.includes("gzip");
    if (gzip) headers.set("Content-Encoding", "gzip");
    return new Response(request.method === "HEAD" ? null : gzip ? zipped[pathname] : file.body, { headers });
  },
};
