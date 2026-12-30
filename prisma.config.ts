import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// No pisa variables ya definidas: las pruebas pasan su propia DATABASE_URL.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/models",
  migrations: { path: "prisma/migrations", seed: "node prisma/seed.ts" },
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
