import type { NextConfig } from "next";
import { HSTS_HEADER, STATIC_SECURITY_HEADERS } from "./src/lib/security/csp";

const isProd = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
  /* Clean Next.js configuration */
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Do not advertise the framework in responses.
  poweredByHeader: false,
  // Never publish browser source maps (they would expose the source code).
  productionBrowserSourceMaps: false,
  async headers() {
    return [
      {
        // Every route, including API routes and static files. The per-request
        // Content-Security-Policy (with its nonce) is set in src/middleware.ts.
        source: "/:path*",
        headers: [...STATIC_SECURITY_HEADERS, ...(isProd ? [HSTS_HEADER] : [])],
      },
    ];
  },
};

export default nextConfig;
