import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { createContactDefaults } from "../src/modules/contacts/defaults.ts";
import { createDefaultBranch } from "../src/modules/inventory/defaults.ts";
import { createProductDefaults } from "../src/modules/products/defaults.ts";

const { DATABASE_URL, SEED_EMAIL, SEED_PASSWORD, NODE_ENV } = process.env;
if (NODE_ENV === "production") throw new Error("El seed es solo para desarrollo");
if (!SEED_EMAIL || !SEED_PASSWORD) throw new Error("Faltan SEED_EMAIL y SEED_PASSWORD");

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DATABASE_URL }) });

if (await db.user.findUnique({ where: { email: SEED_EMAIL } })) {
  console.log("El usuario inicial ya existe; no hay nada que hacer.");
} else {
  const password = await hashPassword(SEED_PASSWORD);
  await db.$transaction(async (tx) => {
    const company = await tx.company.create({ data: { name: "Empresa demo", code: "DEMO" } });
    const role = await tx.role.create({
      data: { companyId: company.id, name: "Administrador", permissions: ["*"] },
    });
    await createContactDefaults(tx, company.id);
    await createProductDefaults(tx, company.id);
    await createDefaultBranch(tx, company.id);
    const user = await tx.user.create({
      data: { name: "Administrador", email: SEED_EMAIL, isAdmin: true },
    });
    await tx.account.create({
      data: { userId: user.id, accountId: user.id, providerId: "credential", password },
    });
    await tx.membership.create({
      data: { userId: user.id, companyId: company.id, roleId: role.id, allBranches: true },
    });
  });
  console.log(`Usuario inicial creado: ${SEED_EMAIL}`);
}
await db.$disconnect();
