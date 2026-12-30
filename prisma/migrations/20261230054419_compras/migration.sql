-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CANCELLED');

-- CreateTable
CREATE TABLE "ProductUnit" (
    "companyId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "ProductUnit_pkey" PRIMARY KEY ("productId","name")
);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'DRAFT',
    "supplierId" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "supplierTaxId" TEXT,
    "buyerId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "expectedDate" DATE,
    "notes" TEXT NOT NULL DEFAULT '',
    "subtotal" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "pending" BOOLEAN NOT NULL DEFAULT false,
    "closedAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "productId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "movesStock" BOOLEAN NOT NULL,
    "unitName" TEXT NOT NULL,
    "factor" DECIMAL(18,4) NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unitCost" DECIMAL(18,4) NOT NULL,
    "discount" DECIMAL(5,2) NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "taxes" JSONB NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "PurchaseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "receivedById" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "stockDocumentId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "purchaseLineId" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "lotCode" TEXT,
    "unitCost" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "ReceiptLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReturn" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "stockDocumentId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReturnLine" (
    "returnId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "receiptLineId" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "PurchaseReturnLine_pkey" PRIMARY KEY ("returnId","receiptLineId")
);

-- CreateIndex
CREATE INDEX "Purchase_companyId_date_idx" ON "Purchase"("companyId", "date");

-- CreateIndex
CREATE INDEX "Purchase_companyId_supplierId_idx" ON "Purchase"("companyId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_companyId_folio_key" ON "Purchase"("companyId", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_id_companyId_key" ON "Purchase"("id", "companyId");

-- CreateIndex
CREATE INDEX "PurchaseLine_purchaseId_idx" ON "PurchaseLine"("purchaseId");

-- CreateIndex
CREATE INDEX "PurchaseLine_productId_idx" ON "PurchaseLine"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseLine_id_companyId_key" ON "PurchaseLine"("id", "companyId");

-- CreateIndex
CREATE INDEX "Receipt_purchaseId_idx" ON "Receipt"("purchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_companyId_folio_key" ON "Receipt"("companyId", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_id_companyId_key" ON "Receipt"("id", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_stockDocumentId_companyId_key" ON "Receipt"("stockDocumentId", "companyId");

-- CreateIndex
CREATE INDEX "ReceiptLine_receiptId_idx" ON "ReceiptLine"("receiptId");

-- CreateIndex
CREATE INDEX "ReceiptLine_purchaseLineId_idx" ON "ReceiptLine"("purchaseLineId");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptLine_id_companyId_key" ON "ReceiptLine"("id", "companyId");

-- CreateIndex
CREATE INDEX "PurchaseReturn_purchaseId_idx" ON "PurchaseReturn"("purchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_companyId_folio_key" ON "PurchaseReturn"("companyId", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_id_companyId_key" ON "PurchaseReturn"("id", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_stockDocumentId_companyId_key" ON "PurchaseReturn"("stockDocumentId", "companyId");

-- CreateIndex
CREATE INDEX "PurchaseReturnLine_receiptLineId_idx" ON "PurchaseReturnLine"("receiptLineId");

-- AddForeignKey
ALTER TABLE "ProductUnit" ADD CONSTRAINT "ProductUnit_productId_companyId_fkey" FOREIGN KEY ("productId", "companyId") REFERENCES "Product"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_supplierId_companyId_fkey" FOREIGN KEY ("supplierId", "companyId") REFERENCES "Contact"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_buyerId_companyId_fkey" FOREIGN KEY ("buyerId", "companyId") REFERENCES "Membership"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_warehouseId_companyId_fkey" FOREIGN KEY ("warehouseId", "companyId") REFERENCES "Warehouse"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_purchaseId_companyId_fkey" FOREIGN KEY ("purchaseId", "companyId") REFERENCES "Purchase"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_productId_companyId_fkey" FOREIGN KEY ("productId", "companyId") REFERENCES "Product"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_purchaseId_companyId_fkey" FOREIGN KEY ("purchaseId", "companyId") REFERENCES "Purchase"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_receivedById_companyId_fkey" FOREIGN KEY ("receivedById", "companyId") REFERENCES "Membership"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_warehouseId_companyId_fkey" FOREIGN KEY ("warehouseId", "companyId") REFERENCES "Warehouse"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_stockDocumentId_companyId_fkey" FOREIGN KEY ("stockDocumentId", "companyId") REFERENCES "StockDocument"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptLine" ADD CONSTRAINT "ReceiptLine_receiptId_companyId_fkey" FOREIGN KEY ("receiptId", "companyId") REFERENCES "Receipt"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptLine" ADD CONSTRAINT "ReceiptLine_purchaseLineId_companyId_fkey" FOREIGN KEY ("purchaseLineId", "companyId") REFERENCES "PurchaseLine"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_purchaseId_companyId_fkey" FOREIGN KEY ("purchaseId", "companyId") REFERENCES "Purchase"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_warehouseId_companyId_fkey" FOREIGN KEY ("warehouseId", "companyId") REFERENCES "Warehouse"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_stockDocumentId_companyId_fkey" FOREIGN KEY ("stockDocumentId", "companyId") REFERENCES "StockDocument"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnLine" ADD CONSTRAINT "PurchaseReturnLine_returnId_companyId_fkey" FOREIGN KEY ("returnId", "companyId") REFERENCES "PurchaseReturn"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnLine" ADD CONSTRAINT "PurchaseReturnLine_receiptLineId_companyId_fkey" FOREIGN KEY ("receiptLineId", "companyId") REFERENCES "ReceiptLine"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

