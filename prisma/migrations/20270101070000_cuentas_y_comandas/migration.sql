-- CreateEnum
CREATE TYPE "BillType" AS ENUM ('TABLE', 'TAKEOUT', 'DELIVERY');

-- CreateEnum
CREATE TYPE "KitchenArea" AS ENUM ('KITCHEN', 'BAR', 'NONE');

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "area" "KitchenArea";

-- AlterTable
ALTER TABLE "SaleLine" ADD COLUMN     "sentId" TEXT;

-- CreateTable
CREATE TABLE "DiningTable" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "zone" TEXT NOT NULL DEFAULT '',
    "position" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiningTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "saleId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "type" "BillType" NOT NULL,
    "tableId" TEXT,
    "guests" INTEGER,
    "name" TEXT NOT NULL DEFAULT '',
    "phone" TEXT,
    "address" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("saleId")
);

-- CreateTable
CREATE TABLE "KitchenOrder" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "area" "KitchenArea" NOT NULL,
    "sentById" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "KitchenOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KitchenItem" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "detail" TEXT[],
    "readyAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,

    CONSTRAINT "KitchenItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DiningTable_branchId_name_key" ON "DiningTable"("branchId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "DiningTable_id_companyId_key" ON "DiningTable"("id", "companyId");

-- CreateIndex
CREATE INDEX "Bill_tableId_idx" ON "Bill"("tableId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_saleId_companyId_key" ON "Bill"("saleId", "companyId");

-- CreateIndex
CREATE INDEX "KitchenOrder_branchId_area_doneAt_idx" ON "KitchenOrder"("branchId", "area", "doneAt");

-- CreateIndex
CREATE INDEX "KitchenOrder_saleId_idx" ON "KitchenOrder"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "KitchenOrder_id_companyId_key" ON "KitchenOrder"("id", "companyId");

-- CreateIndex
CREATE INDEX "KitchenItem_orderId_idx" ON "KitchenItem"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "KitchenItem_id_companyId_key" ON "KitchenItem"("id", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleLine_sentId_companyId_key" ON "SaleLine"("sentId", "companyId");

-- AddForeignKey
ALTER TABLE "DiningTable" ADD CONSTRAINT "DiningTable_branchId_companyId_fkey" FOREIGN KEY ("branchId", "companyId") REFERENCES "Branch"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_saleId_companyId_fkey" FOREIGN KEY ("saleId", "companyId") REFERENCES "Sale"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_tableId_companyId_fkey" FOREIGN KEY ("tableId", "companyId") REFERENCES "DiningTable"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenOrder" ADD CONSTRAINT "KitchenOrder_branchId_companyId_fkey" FOREIGN KEY ("branchId", "companyId") REFERENCES "Branch"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenOrder" ADD CONSTRAINT "KitchenOrder_saleId_companyId_fkey" FOREIGN KEY ("saleId", "companyId") REFERENCES "Sale"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenOrder" ADD CONSTRAINT "KitchenOrder_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenItem" ADD CONSTRAINT "KitchenItem_orderId_companyId_fkey" FOREIGN KEY ("orderId", "companyId") REFERENCES "KitchenOrder"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_sentId_companyId_fkey" FOREIGN KEY ("sentId", "companyId") REFERENCES "KitchenItem"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Quien usa la caja también toma pedidos.
UPDATE "Role" SET "permissions" = array_append("permissions", 'pos.order')
WHERE 'pos.use' = ANY("permissions") AND NOT 'pos.order' = ANY("permissions");
