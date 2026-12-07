import { writeFileSync } from "node:fs";
import { openApiDocument } from "./spec.js";

// Saves the document as a file to share or import into Postman: npm run openapi
writeFileSync(new URL("../../../../docs/openapi.json", import.meta.url), `${JSON.stringify(openApiDocument, null, 2)}\n`);
