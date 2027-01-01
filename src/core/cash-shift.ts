import "server-only";
import type { Ctx } from "./context";
import { dayOf } from "./dates";
import type { Tx } from "./db";

/**
 * Turno abierto de quien registra un cobro en efectivo con fecha `date`, o null si no le toca:
 * lo que se cobró antes de abrir no está en el cajón. No se cierra hasta que termine la transacción.
 */
export async function cashShift(tx: Tx, { companyId, userId }: Ctx, date: string) {
  const [open] = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Shift"
    WHERE "companyId" = ${companyId} AND "cashierId" = ${userId} AND "closedAt" IS NULL
    FOR SHARE`;
  if (!open) return null;
  const { openedAt } = await tx.shift.findUniqueOrThrow({ where: { id: open.id } });
  return date >= dayOf(openedAt) ? open.id : null;
}
