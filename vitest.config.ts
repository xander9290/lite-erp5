import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

process.loadEnvFile(".env");
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Falta TEST_DATABASE_URL");
// Las pruebas nunca tocan la base de desarrollo.
process.env.DATABASE_URL = url;

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: { "@": path("./src"), "server-only": path("./node_modules/server-only/empty.js") },
  },
  test: { globalSetup: "./tests/setup.ts", env: { DATABASE_URL: url } },
});
