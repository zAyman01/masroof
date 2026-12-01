import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@masroof/domain"],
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
