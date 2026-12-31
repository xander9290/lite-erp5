import "server-only";
import type { Ctx } from "./context";
import type { Tx } from "./db";
import { UserError } from "./errors";

/** Un documento es de la sucursal de su almacén: solo lo mueve quien trabaja en ella. */
export async function assertBranch(tx: Tx, ctx: Ctx, warehouseId: string) {
  const { branch } = await tx.warehouse.findUniqueOrThrow({
    where: { id: warehouseId, companyId: ctx.companyId },
    include: { branch: true },
  });
  if (!ctx.branchIds.includes(branch.id))
    throw new UserError(`Es de la sucursal ${branch.name}, donde no trabajas.`);
  return branch.id;
}

/**
 * Comprueba el almacén elegido: de la sucursal activa o, si el documento ya existe
 * con el almacén `current`, de la misma sucursal que ese.
 */
export async function assertWarehouse(tx: Tx, ctx: Ctx, id: string, current?: string) {
  const branchId = current ? await assertBranch(tx, ctx, current) : ctx.branchId;
  const warehouse = await tx.warehouse.findFirst({
    where: { id, companyId: ctx.companyId, active: true },
  });
  if (!warehouse) throw new UserError("El almacén no existe o está archivado.");
  if (warehouse.branchId !== branchId)
    throw new UserError(
      `${warehouse.name} es de otra sucursal. ${current ? "Elige uno de la misma." : "Cambia de sucursal arriba para usarlo."}`,
    );
}
