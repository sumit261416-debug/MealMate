import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  // Admin panel is cookie-authenticated and fully dynamic.
  cacheComponents: false,
  // A self-contained build, hosted as a Neon Function (apps/api/neon.ts).
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  // Nothing uses next/image, and its optimizer would more than double the build.
  images: { unoptimized: true },
  turbopack: {
    root: path.join(__dirname, "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
