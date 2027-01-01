import "server-only";
import type { Tx } from "@/core/db";
import type { Decimal } from "@/core/money";
import { Prisma } from "@/generated/prisma/client";

/**
 * Lo apartado por producto, almacén y lote: vendido y sin surtir, menos lo devuelto.
 * Sigue contando en las existencias, pero no está disponible.
 */
export const reserved = (companyId: string) => Prisma.sql`
  SELECT l."productId", s."warehouseId", k."id" AS "lotId",
    SUM(l."quantity" - COALESCE((
      SELECT SUM(rl."quantity") FROM "SaleReturnLine" rl
      JOIN "SaleReturn" r ON r."id" = rl."returnId" AND r."cancelledAt" IS NULL
      WHERE rl."saleLineId" = l."id"
    ), 0)) AS quantity
  FROM "SaleLine" l
  JOIN "Sale" s ON s."id" = l."saleId"
  LEFT JOIN "Lot" k ON k."productId" = l."productId" AND k."code" = l."lotCode"
  WHERE s."companyId" = ${companyId} AND s."stage" = 'TO_PICK' AND l."movesStock"
  GROUP BY 1, 2, 3`;

type Reserved = {
  productId: string;
  warehouseId: string;
  lotId: string | null;
  quantity: Decimal;
};

export const reservedRows = (
  client: Pick<Tx, "$queryRaw">,
  companyId: string,
  productIds: string[],
) =>
  client.$queryRaw<Reserved[]>`
    SELECT * FROM (${reserved(companyId)}) r
    WHERE r.quantity > 0 AND r."productId" = ANY(${productIds})`;
