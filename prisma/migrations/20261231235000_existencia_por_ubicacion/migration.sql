-- AlterTable
ALTER TABLE "StockDocumentLine" ADD COLUMN     "locationId" TEXT,
ADD COLUMN     "toLocationId" TEXT;

-- AlterTable
ALTER TABLE "StockMinimum" DROP COLUMN "location",
ADD COLUMN     "locationId" TEXT;

-- AlterTable
ALTER TABLE "StockMove" ADD COLUMN     "locationId" TEXT;

-- CreateTable
CREATE TABLE "Location" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Location_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Location_warehouseId_code_key" ON "Location"("warehouseId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Location_id_companyId_key" ON "Location"("id", "companyId");

-- AddForeignKey
ALTER TABLE "Location" ADD CONSTRAINT "Location_warehouseId_companyId_fkey" FOREIGN KEY ("warehouseId", "companyId") REFERENCES "Warehouse"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT "StockDocumentLine_locationId_companyId_fkey" FOREIGN KEY ("locationId", "companyId") REFERENCES "Location"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocumentLine" ADD CONSTRAINT "StockDocumentLine_toLocationId_companyId_fkey" FOREIGN KEY ("toLocationId", "companyId") REFERENCES "Location"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMove" ADD CONSTRAINT "StockMove_locationId_companyId_fkey" FOREIGN KEY ("locationId", "companyId") REFERENCES "Location"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMinimum" ADD CONSTRAINT "StockMinimum_locationId_companyId_fkey" FOREIGN KEY ("locationId", "companyId") REFERENCES "Location"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

