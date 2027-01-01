-- AlterEnum
ALTER TYPE "SaleInvoiceKind" ADD VALUE 'WAYBILL';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "maybeHazardous" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SaleInvoice" ADD COLUMN     "tripId" TEXT;

-- CreateIndex
CREATE INDEX "SaleInvoice_tripId_idx" ON "SaleInvoice"("tripId");

-- AddForeignKey
ALTER TABLE "SaleInvoice" ADD CONSTRAINT "SaleInvoice_tripId_companyId_fkey" FOREIGN KEY ("tripId", "companyId") REFERENCES "Trip"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

