import type { Tx } from "@/core/db";

/** Almacén con el que nace cada empresa. */
export const createDefaultWarehouse = (tx: Tx, companyId: string) =>
  tx.warehouse.create({ data: { companyId, name: "Almacén principal" } });
