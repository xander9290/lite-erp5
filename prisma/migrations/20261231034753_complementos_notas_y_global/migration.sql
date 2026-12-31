-- CreateEnum
CREATE TYPE "SaleInvoiceKind" AS ENUM ('SALE', 'PAYMENT', 'CREDIT', 'GLOBAL');

-- AlterTable
ALTER TABLE "SaleInvoice" ADD COLUMN     "dateFrom" DATE,
ADD COLUMN     "dateTo" DATE,
ADD COLUMN     "kind" "SaleInvoiceKind" NOT NULL DEFAULT 'SALE',
ADD COLUMN     "paymentId" TEXT,
ADD COLUMN     "returnId" TEXT,
ALTER COLUMN "saleId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "GlobalInvoiceSale" (
    "invoiceId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "returnIds" TEXT[],

    CONSTRAINT "GlobalInvoiceSale_pkey" PRIMARY KEY ("invoiceId","saleId")
);

-- CreateIndex
CREATE INDEX "GlobalInvoiceSale_saleId_idx" ON "GlobalInvoiceSale"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_id_companyId_key" ON "Payment"("id", "companyId");

-- AddForeignKey
ALTER TABLE "SaleInvoice" ADD CONSTRAINT "SaleInvoice_paymentId_companyId_fkey" FOREIGN KEY ("paymentId", "companyId") REFERENCES "Payment"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleInvoice" ADD CONSTRAINT "SaleInvoice_returnId_companyId_fkey" FOREIGN KEY ("returnId", "companyId") REFERENCES "SaleReturn"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GlobalInvoiceSale" ADD CONSTRAINT "GlobalInvoiceSale_invoiceId_companyId_fkey" FOREIGN KEY ("invoiceId", "companyId") REFERENCES "SaleInvoice"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GlobalInvoiceSale" ADD CONSTRAINT "GlobalInvoiceSale_saleId_companyId_fkey" FOREIGN KEY ("saleId", "companyId") REFERENCES "Sale"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

