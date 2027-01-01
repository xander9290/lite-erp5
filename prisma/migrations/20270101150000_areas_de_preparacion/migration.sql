-- Las áreas pasan de dos fijas a un catálogo por empresa.
CREATE TABLE "PrepArea" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrepArea_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrepArea_companyId_name_key" ON "PrepArea"("companyId", "name");
CREATE UNIQUE INDEX "PrepArea_id_companyId_key" ON "PrepArea"("id", "companyId");
ALTER TABLE "PrepArea" ADD CONSTRAINT "PrepArea_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "PrepArea" ("id", "companyId", "name", "position", "updatedAt")
SELECT gen_random_uuid()::text, c."id", a."name", a."position", now()
FROM "Company" c CROSS JOIN (VALUES ('Cocina', 1), ('Barra', 2)) AS a("name", "position");

-- Categorías
ALTER TABLE "Category" ADD COLUMN "areaId" TEXT, ADD COLUMN "prepared" BOOLEAN NOT NULL DEFAULT true;
UPDATE "Category" SET "prepared" = false WHERE "area" = 'NONE';
UPDATE "Category" c SET "areaId" = a."id" FROM "PrepArea" a
WHERE a."companyId" = c."companyId"
  AND a."name" = CASE c."area" WHEN 'KITCHEN' THEN 'Cocina' WHEN 'BAR' THEN 'Barra' END;
ALTER TABLE "Category" DROP COLUMN "area";
ALTER TABLE "Category" ADD CONSTRAINT "Category_areaId_companyId_fkey" FOREIGN KEY ("areaId", "companyId") REFERENCES "PrepArea"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Comandas
ALTER TABLE "KitchenOrder" ADD COLUMN "areaId" TEXT;
UPDATE "KitchenOrder" o SET "areaId" = a."id" FROM "PrepArea" a
WHERE a."companyId" = o."companyId"
  AND a."name" = CASE o."area" WHEN 'BAR' THEN 'Barra' ELSE 'Cocina' END;
DROP INDEX "KitchenOrder_branchId_area_doneAt_idx";
ALTER TABLE "KitchenOrder" DROP COLUMN "area", ALTER COLUMN "areaId" SET NOT NULL;
CREATE INDEX "KitchenOrder_branchId_areaId_doneAt_idx" ON "KitchenOrder"("branchId", "areaId", "doneAt");
ALTER TABLE "KitchenOrder" ADD CONSTRAINT "KitchenOrder_areaId_companyId_fkey" FOREIGN KEY ("areaId", "companyId") REFERENCES "PrepArea"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Impresoras
ALTER TABLE "Device" ADD COLUMN "printsBills" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Device" SET "printsBills" = true WHERE 'BILL' = ANY("uses");
CREATE TABLE "_DeviceToPrepArea" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_DeviceToPrepArea_AB_pkey" PRIMARY KEY ("A","B")
);
INSERT INTO "_DeviceToPrepArea" ("A", "B")
SELECT d."id", a."id" FROM "Device" d JOIN "PrepArea" a ON a."companyId" = d."companyId"
WHERE (a."name" = 'Cocina' AND 'KITCHEN' = ANY(d."uses")) OR (a."name" = 'Barra' AND 'BAR' = ANY(d."uses"));
CREATE INDEX "_DeviceToPrepArea_B_index" ON "_DeviceToPrepArea"("B");
ALTER TABLE "_DeviceToPrepArea" ADD CONSTRAINT "_DeviceToPrepArea_A_fkey" FOREIGN KEY ("A") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "_DeviceToPrepArea" ADD CONSTRAINT "_DeviceToPrepArea_B_fkey" FOREIGN KEY ("B") REFERENCES "PrepArea"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Device" DROP COLUMN "uses";

DROP TYPE "KitchenArea";
DROP TYPE "PrintUse";
