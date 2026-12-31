import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Loaded from node_modules as they are: bundled, they lose the native file PDF reading needs.
  serverExternalPackages: ["pdf-parse", "@napi-rs/canvas"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
