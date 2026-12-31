-- DropForeignKey
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_saleId_companyId_fkey";

-- DropIndex
DROP INDEX "Payment_saleId_idx";

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN "customerId" TEXT,
ADD COLUMN     "customerName" TEXT;

-- CreateTable
CREATE TABLE "PaymentLine" (
    "paymentId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "PaymentLine_pkey" PRIMARY KEY ("paymentId","saleId")
);

-- Cada cobro existente queda con una línea: su venta.
INSERT INTO "PaymentLine" ("paymentId", "companyId", "saleId", "amount")
SELECT "id", "companyId", "saleId", "amount" FROM "Payment";
UPDATE "Payment" p SET "customerId" = s."customerId", "customerName" = s."customerName"
FROM "Sale" s WHERE s."id" = p."saleId";
UPDATE "SaleInvoice" SET "saleId" = NULL WHERE "kind" = 'PAYMENT';
ALTER TABLE "Payment" ALTER COLUMN "customerId" SET NOT NULL,
ALTER COLUMN "customerName" SET NOT NULL,
DROP COLUMN "saleId";

-- CreateIndex
CREATE INDEX "PaymentLine_saleId_idx" ON "PaymentLine"("saleId");

-- CreateIndex
CREATE INDEX "Payment_companyId_date_idx" ON "Payment"("companyId", "date");

-- CreateIndex
CREATE INDEX "Payment_companyId_customerId_idx" ON "Payment"("companyId", "customerId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_customerId_companyId_fkey" FOREIGN KEY ("customerId", "companyId") REFERENCES "Contact"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentLine" ADD CONSTRAINT "PaymentLine_paymentId_companyId_fkey" FOREIGN KEY ("paymentId", "companyId") REFERENCES "Payment"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentLine" ADD CONSTRAINT "PaymentLine_saleId_companyId_fkey" FOREIGN KEY ("saleId", "companyId") REFERENCES "Sale"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

