import "server-only";
import type { Tx } from "./db";

/**
 * Siguiente folio de `key` en la empresa, por ejemplo "PED-00001".
 * La fila queda bloqueada hasta que termine la transacción, así que no hay
 * duplicados, y un rollback tampoco deja huecos.
 */
export async function nextFolio(tx: Tx, companyId: string, key: string, prefix: string) {
  const seq = await tx.sequence.upsert({
    where: { companyId_key: { companyId, key } },
    create: { companyId, key, prefix, next: 2 },
    update: { next: { increment: 1 } },
  });
  return seq.prefix + String(seq.next - 1).padStart(seq.padding, "0");
}

/**
 * Folio de un documento: "COB/00001".
 * Con su almacén lleva también el código de la sucursal, con numeración propia: "MTZ/VTA/00001".
 */
export async function documentFolio(
  tx: Tx,
  companyId: string,
  key: string,
  prefix: string,
  warehouseId?: string,
) {
  if (!warehouseId) return nextFolio(tx, companyId, key, prefix);
  const { branch } = await tx.warehouse.findUniqueOrThrow({
    where: { id: warehouseId, companyId },
    include: { branch: true },
  });
  // La numeración es del código y no de la sucursal: si cambia, no se repite ningún folio.
  return `${branch.code}/${await nextFolio(tx, companyId, `${branch.code}.${key}`, prefix)}`;
}

const orders = (companyId: string, branchId: string) => ({
  companyId_key: { companyId, key: `${branchId}.order` },
});

/** Número de la siguiente orden de restaurante de una sucursal: 1, 2, 3… */
export async function nextOrder(tx: Tx, companyId: string, branchId: string) {
  const where = orders(companyId, branchId);
  for (;;) {
    const { next } = await tx.sequence.upsert({
      where,
      create: { ...where.companyId_key, prefix: "", next: 2 },
      update: { next: { increment: 1 } },
    });
    // Una cuenta que quedó abierta de otro turno conserva el suyo: no se repite.
    const taken = await tx.sale.count({
      where: { companyId, status: "DRAFT", orderNumber: next - 1, warehouse: { branchId } },
    });
    if (!taken) return next - 1;
  }
}

/** La siguiente orden vuelve a ser la 1. */
export const restartOrders = (tx: Tx, companyId: string, branchId: string) =>
  tx.sequence.updateMany({ where: orders(companyId, branchId).companyId_key, data: { next: 1 } });
