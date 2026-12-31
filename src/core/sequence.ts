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
 * Folio de un documento, con el código de su empresa: "DEMO-COB-00001".
 * Con su almacén lleva también el de la sucursal, con numeración propia: "DEMO-MTZ-VTA-00001".
 */
export async function documentFolio(
  tx: Tx,
  companyId: string,
  key: string,
  prefix: string,
  warehouseId?: string,
) {
  const { code } = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
  if (!warehouseId) return `${code}-${await nextFolio(tx, companyId, key, prefix)}`;
  const { branch } = await tx.warehouse.findUniqueOrThrow({
    where: { id: warehouseId, companyId },
    include: { branch: true },
  });
  // La numeración es del código y no de la sucursal: si cambia, no se repite ningún folio.
  const folio = await nextFolio(tx, companyId, `${branch.code}.${key}`, prefix);
  return `${code}-${branch.code}-${folio}`;
}
