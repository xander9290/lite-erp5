import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";

const globalDb = globalThis as { db?: PrismaClient };

export const db =
  globalDb.db ??
  new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

// Evita abrir conexiones nuevas en cada recarga de desarrollo.
if (process.env.NODE_ENV !== "production") globalDb.db = db;

export type Tx = Prisma.TransactionClient;
