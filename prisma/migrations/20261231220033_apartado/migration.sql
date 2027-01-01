-- La mercancía por surtir ahora se aparta y sale al surtirse. Lo que ya había salido regresa con
-- movimientos inversos: la venta y sus devoluciones, porque nada de eso dejó el estante.
CREATE TEMP TABLE "_unpicked" AS
SELECT d."id" FROM "StockDocument" d
WHERE d."status" = 'CONFIRMED' AND d."id" IN (
  SELECT s."stockDocumentId" FROM "Sale" s WHERE s."stage" = 'TO_PICK'
  UNION
  SELECT r."stockDocumentId" FROM "SaleReturn" r
  JOIN "Sale" s ON s."id" = r."saleId"
  WHERE s."stage" = 'TO_PICK' AND r."cancelledAt" IS NULL
);

INSERT INTO "StockMove" ("companyId", "documentId", "productId", "warehouseId", "lotId", "quantity", "unitCost")
SELECT m."companyId", m."documentId", m."productId", m."warehouseId", m."lotId", -m."quantity", m."unitCost"
FROM "StockMove" m WHERE m."documentId" IN (SELECT "id" FROM "_unpicked")
ORDER BY m."id" DESC;

UPDATE "Sale" SET "stockDocumentId" = NULL WHERE "stockDocumentId" IN (SELECT "id" FROM "_unpicked");
UPDATE "SaleReturn" SET "stockDocumentId" = NULL WHERE "stockDocumentId" IN (SELECT "id" FROM "_unpicked");
UPDATE "StockDocument" SET "status" = 'CANCELLED', "cancelledAt" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" IN (SELECT "id" FROM "_unpicked");

DROP TABLE "_unpicked";
