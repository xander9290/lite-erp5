import { randomUUID } from "node:crypto";
import type { Ctx } from "@/core/context";
import { db } from "@/core/db";
import { createCompany } from "@/modules/admin/service";

/** Empresa nueva con un administrador, aislada de las demás pruebas. */
export async function newCompany(): Promise<Ctx> {
  const user = await db.user.create({
    data: { name: "Admin", email: `${randomUUID()}@example.test`, isAdmin: true },
  });
  const company = await createCompany(user.id, {
    name: "Empresa",
    code: randomUUID().slice(0, 8).toUpperCase(),
    taxId: "",
  });
  const { id: branchId } = await db.branch.findFirstOrThrow({ where: { companyId: company.id } });
  return {
    userId: user.id,
    companyId: company.id,
    branchId,
    branchIds: [branchId],
    allBranches: false,
    permissions: ["*"],
  };
}
