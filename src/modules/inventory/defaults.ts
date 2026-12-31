import type { Tx } from "@/core/db";

/** Sucursal y almacén con los que nace cada empresa. */
export async function createDefaultBranch(tx: Tx, companyId: string) {
  const branch = await tx.branch.create({ data: { companyId, name: "Matriz", code: "MTZ" } });
  await tx.warehouse.create({
    data: { companyId, branchId: branch.id, name: "Almacén principal" },
  });
}
