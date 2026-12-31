import "server-only";
import type { Tx } from "@/core/db";
import type { Decimal } from "@/core/money";
import { Prisma } from "@/generated/prisma/client";

/**
 * Lo vendido que sigue en el estante, por producto y almacén: ya salió de las existencias,
 * pero nadie lo ha surtido. No cuenta lo devuelto.
 */
export const toPick = (companyId: string) => Prisma.sql`
  SELECT l."productId", s."warehouseId",
    SUM(l."quantity" - COALESCE((
      SELECT SUM(rl."quantity") FROM "SaleReturnLine" rl
      JOIN "SaleReturn" r ON r."id" = rl."returnId" AND r."cancelledAt" IS NULL
      WHERE rl."saleLineId" = l."id"
    ), 0)) AS quantity
  FROM "SaleLine" l
  JOIN "Sale" s ON s."id" = l."saleId"
  WHERE s."companyId" = ${companyId} AND s."stage" = 'TO_PICK' AND l."movesStock"
  GROUP BY 1, 2`;

export const toPickRows = (client: Pick<Tx, "$queryRaw">, companyId: string, products: string[]) =>
  client.$queryRaw<
    { productId: string; warehouseId: string; name: string; symbol: string; quantity: Decimal }[]
  >`
    SELECT t.*, p."name", u."symbol" FROM (${toPick(companyId)}) t
    JOIN "Product" p ON p."id" = t."productId"
    JOIN "Unit" u ON u."id" = p."unitId"
    WHERE t.quantity > 0 AND t."productId" = ANY(${products})
    ORDER BY p."name"`;
