-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "part" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "Tip" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "received" DECIMAL(18,2),
    "moveId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "Tip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Tip_shiftId_idx" ON "Tip"("shiftId");

-- CreateIndex
CREATE INDEX "Tip_saleId_idx" ON "Tip"("saleId");

-- CreateIndex
CREATE INDEX "Tip_moveId_idx" ON "Tip"("moveId");

-- CreateIndex
CREATE UNIQUE INDEX "CashMove_id_companyId_key" ON "CashMove"("id", "companyId");

-- AddForeignKey
ALTER TABLE "Tip" ADD CONSTRAINT "Tip_saleId_companyId_fkey" FOREIGN KEY ("saleId", "companyId") REFERENCES "Sale"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tip" ADD CONSTRAINT "Tip_shiftId_companyId_fkey" FOREIGN KEY ("shiftId", "companyId") REFERENCES "Shift"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tip" ADD CONSTRAINT "Tip_moveId_companyId_fkey" FOREIGN KEY ("moveId", "companyId") REFERENCES "CashMove"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

