import "server-only";
import type { Ctx } from "@/core/context";
import type { Tx } from "@/core/db";
import { UserError } from "@/core/errors";
import type { Prisma } from "@/generated/prisma/client";
import { carriedBy, onRoute, unreceived } from "@/modules/inventory";

/** Un traspaso como lo necesita un viaje. */
export const transferCargo = {
  warehouse: true,
  toWarehouse: { include: { branch: true } },
  moves: { include: { product: { include: { unit: true } }, lot: true }, orderBy: { id: "asc" } },
  stops: carriedBy,
} satisfies Prisma.StockDocumentInclude;

export type TransferCargo = Prisma.StockDocumentGetPayload<{ include: typeof transferCargo }>;

/** Bloquea los traspasos, para que no se cancelen ni se reciban mientras tanto. */
export async function lockTransfers(tx: Tx, { companyId }: Ctx, ids: string[]) {
  if (!ids.length) return [];
  await tx.$queryRaw`
    SELECT 1 FROM "StockDocument" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
  return tx.stockDocument.findMany({
    where: { id: { in: ids }, companyId, type: "TRANSFER" },
    include: transferCargo,
  });
}

/** Por qué un traspaso no puede ir en el viaje; `null` si puede. */
export function transferProblem(d: TransferCargo, tripId?: string | null) {
  if (d.status !== "SENT") return `${d.folio} no está en tránsito. Quítalo del viaje.`;
  const other = onRoute(d) ?? d.stops.find((s) => s.trip.status === "DRAFT" && s.tripId !== tripId);
  if (other) return `${d.folio} ya está en el viaje ${other.trip.folio}.`;
  const done = unreceived(d);
  return done
    ? `${d.folio} ya se entregó en el viaje ${done.trip.folio}; falta que la sucursal lo reciba.`
    : null;
}

export function assertTransfers(transfers: TransferCargo[], tripId: string | null) {
  for (const d of transfers) {
    const problem = transferProblem(d, tripId);
    if (problem) throw new UserError(problem);
  }
}
