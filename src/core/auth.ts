import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { db } from "./db";

export const auth = betterAuth({
  database: prismaAdapter(db, { provider: "postgresql" }),
  // Los usuarios los crea un administrador; no hay registro público.
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 10 },
  user: { additionalFields: { isAdmin: { type: "boolean", input: false } } },
  session: {
    additionalFields: {
      companyId: { type: "string", required: false, input: false },
      branchId: { type: "string", required: false, input: false },
    },
  },
});
