-- CreateEnum
CREATE TYPE "SaleInvoiceStatus" AS ENUM ('PENDING', 'REJECTED', 'STAMPED', 'CANCELLING', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SatTax" AS ENUM ('ISR', 'IVA', 'IEPS', 'IVA_EXEMPT');

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "fiscalZip" TEXT,
ADD COLUMN     "legalName" TEXT,
ADD COLUMN     "taxRegime" TEXT;

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "cfdiUse" TEXT,
ADD COLUMN     "taxRegime" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "satCode" TEXT;

-- AlterTable
ALTER TABLE "Tax" ADD COLUMN     "satTax" "SatTax";

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "satCode" TEXT;

-- CreateTable
CREATE TABLE "SaleInvoice" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "status" "SaleInvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "saleId" TEXT NOT NULL,
    "replacesId" TEXT,
    "customerName" TEXT NOT NULL,
    "customerTaxId" TEXT NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "environment" TEXT NOT NULL,
    "customId" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "payload" TEXT NOT NULL,
    "uuid" TEXT,
    "stampedAt" TIMESTAMP(3),
    "xml" TEXT,
    "stamp" JSONB NOT NULL DEFAULT '{}',
    "message" TEXT NOT NULL DEFAULT '',
    "cancelReason" TEXT,
    "cancelNote" TEXT NOT NULL DEFAULT '',
    "cancelSentAt" TIMESTAMP(3),
    "receipt" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SaleInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SaleInvoice_customId_key" ON "SaleInvoice"("customId");

-- CreateIndex
CREATE INDEX "SaleInvoice_saleId_idx" ON "SaleInvoice"("saleId");

-- CreateIndex
CREATE INDEX "SaleInvoice_companyId_sentAt_idx" ON "SaleInvoice"("companyId", "sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "SaleInvoice_companyId_folio_key" ON "SaleInvoice"("companyId", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "SaleInvoice_companyId_uuid_key" ON "SaleInvoice"("companyId", "uuid");

-- CreateIndex
CREATE UNIQUE INDEX "SaleInvoice_id_companyId_key" ON "SaleInvoice"("id", "companyId");

-- AddForeignKey
ALTER TABLE "SaleInvoice" ADD CONSTRAINT "SaleInvoice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleInvoice" ADD CONSTRAINT "SaleInvoice_saleId_companyId_fkey" FOREIGN KEY ("saleId", "companyId") REFERENCES "Sale"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleInvoice" ADD CONSTRAINT "SaleInvoice_replacesId_companyId_fkey" FOREIGN KEY ("replacesId", "companyId") REFERENCES "SaleInvoice"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Claves del SAT de las unidades e impuestos con los que nace cada empresa.
UPDATE "Unit" SET "satCode" = 'H87' WHERE "name" = 'Pieza';
UPDATE "Unit" SET "satCode" = 'KGM' WHERE "name" = 'Kilogramo';
UPDATE "Unit" SET "satCode" = 'E48' WHERE "name" = 'Servicio';
UPDATE "Tax" SET "satTax" = 'IVA' WHERE "name" IN ('IVA 16 %', 'IVA 0 %');
