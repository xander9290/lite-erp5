import "server-only";
import type { Tx } from "@/core/db";
import type { Decimal } from "@/core/money";
import { Prisma } from "@/generated/prisma/client";

/**
 * Lo que va en camino por producto, lote y almacén que lo espera: lo que salió en un traspaso y
 * no ha entrado. No está en ningún almacén, pero sigue siendo de la empresa.
 */
export const transit = (companyId: string) => Prisma.sql`
  SELECT v."productId", d."toWarehouseId" AS "warehouseId", v."lotId", -SUM(v."quantity") AS quantity
  FROM "StockMove" v
  JOIN "StockDocument" d ON d."id" = v."documentId"
  WHERE d."companyId" = ${companyId} AND d."status" = 'SENT'
  GROUP BY 1, 2, 3 HAVING SUM(v."quantity") < 0`;

type Transit = {
  productId: string;
  warehouseId: string;
  lotId: string | null;
  quantity: Decimal;
};

export const transitRows = (
  client: Pick<Tx, "$queryRaw">,
  companyId: string,
  productIds: string[],
) =>
  client.$queryRaw<Transit[]>`
    SELECT * FROM (${transit(companyId)}) t WHERE t."productId" = ANY(${productIds})`;

/** Producto y lote: así se recibe, aunque venga en varias líneas. */
export const lineKey = (m: { productId: string; lotId: string | null }) =>
  `${m.productId}/${m.lotId ?? ""}`;

/** Lo que falta por recibir de un traspaso, según sus movimientos. */
export function pendingOf<M extends { productId: string; lotId: string | null; quantity: Decimal }>(
  moves: M[],
) {
  const pending = new Map<string, M>();
  for (const m of moves) {
    const key = lineKey(m);
    const before = pending.get(key);
    pending.set(key, {
      ...m,
      quantity: (before?.quantity ?? m.quantity.times(0)).minus(m.quantity),
    });
  }
  return new Map([...pending].filter(([, m]) => m.quantity.greaterThan(0)));
}
