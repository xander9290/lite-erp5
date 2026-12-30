import type { NextConfig } from "next";

// Sin cacheComponents: todas las pantallas dependen de la sesión y leen datos al momento.
const nextConfig: NextConfig = {
  reactCompiler: true,
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};

export default nextConfig;
