import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(), microphone=(self)" },
];

const sensitiveAuthHeaders = [
  ...securityHeaders.filter((h) => h.key !== "Referrer-Policy"),
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cache-Control", value: "no-store" },
];

const immutableHeaders = [
  { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
];

const nextConfig: NextConfig = {
  // The frontend is deployed as a static site: there is no server to run the auth proxy, the
  // Server Actions or the route handlers. Everything dynamic lives in the API.
  output: "export",
  transpilePackages: ["@masroof/domain"],
  images: {
    formats: ["image/avif", "image/webp"],
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts", "motion"],
    proxyTimeout: 120_000,
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/auth/confirm", headers: sensitiveAuthHeaders },
      { source: "/reset-password", headers: sensitiveAuthHeaders },
      { source: "/cursors/:path*", headers: immutableHeaders },
      { source: "/textures/:path*", headers: immutableHeaders },
      { source: "/icons/:path*", headers: immutableHeaders },
      { source: "/fonts/:path*", headers: immutableHeaders },
    ];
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
