-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "received" DECIMAL(18,2);

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "shiftId" TEXT,
ADD COLUMN     "ticketAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Shift" ADD COLUMN     "otherPayments" JSONB;

-- CreateIndex
CREATE INDEX "Sale_shiftId_idx" ON "Sale"("shiftId");

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_shiftId_companyId_fkey" FOREIGN KEY ("shiftId", "companyId") REFERENCES "Shift"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

