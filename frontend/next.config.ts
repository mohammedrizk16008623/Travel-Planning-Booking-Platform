import type { NextConfig } from "next";

/** Where the NestJS backend runs. */
const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:3000";

const nextConfig: NextConfig = {
  // Server actions can receive passwords; email links can contain single-use
  // codes. Keep both out of Next's development terminal logs.
  logging: {
    serverFunctions: false,
    incomingRequests: { ignore: [/\/(?:api\/auth\/)?(?:verify-email|reset-password)\?/] },
  },
  /* config options here */
  // Browser requests to /api/... fall back to the backend when no local Next.js
  // route handler (such as /api/weather or /api/hotels/[code]) matches, so the
  // backend's httpOnly login cookies work without CORS.
  async rewrites() {
    return {
      fallback: [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }],
    };
  },
  cacheComponents: true,
  // The hotels route reads its city snapshots from disk at request time
  outputFileTracingIncludes: {
    "/api/hotels/**": ["./data/hotels/**/*.json"],
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
