import type { NextConfig } from "next";

/**
 * The frontend is deployed as a static site: there is no server to run the auth proxy, the
 * Server Actions or the route handlers. Everything dynamic lives in the API.
 *
 * Response headers are NOT set here. A static export drops the `headers()` block entirely, so
 * Next.js itself warns that the configuration has no effect. The live headers live in
 * `render.yaml`, next to the static site definition, and the Content-Security-Policy is written
 * into each exported page by `scripts/inject-csp.mjs` at build time.
 */
const nextConfig: NextConfig = {
  output: "export",
  transpilePackages: ["@masroof/domain"],
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts", "motion"],
  },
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
