-- CreateEnum
CREATE TYPE "SupplierInvoiceStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "supplierTermId" TEXT;

-- CreateTable
CREATE TABLE "SupplierInvoice" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "status" "SupplierInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "purchaseId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "uuid" TEXT,
    "date" DATE NOT NULL,
    "dueDate" DATE,
    "expected" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "differenceReason" TEXT NOT NULL DEFAULT '',
    "balance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "confirmedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierInvoiceReceipt" (
    "invoiceId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,

    CONSTRAINT "SupplierInvoiceReceipt_pkey" PRIMARY KEY ("invoiceId","receiptId")
);

-- CreateTable
CREATE TABLE "SupplierCredit" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierPayment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "amount" DECIMAL(18,2) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierPaymentLine" (
    "paymentId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "SupplierPaymentLine_pkey" PRIMARY KEY ("paymentId","invoiceId")
);

-- CreateIndex
CREATE INDEX "SupplierInvoice_companyId_supplierId_idx" ON "SupplierInvoice"("companyId", "supplierId");

-- CreateIndex
CREATE INDEX "SupplierInvoice_companyId_date_idx" ON "SupplierInvoice"("companyId", "date");

-- CreateIndex
CREATE INDEX "SupplierInvoice_purchaseId_idx" ON "SupplierInvoice"("purchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierInvoice_companyId_folio_key" ON "SupplierInvoice"("companyId", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierInvoice_id_companyId_key" ON "SupplierInvoice"("id", "companyId");

-- CreateIndex
CREATE INDEX "SupplierInvoiceReceipt_receiptId_idx" ON "SupplierInvoiceReceipt"("receiptId");

-- CreateIndex
CREATE INDEX "SupplierCredit_invoiceId_idx" ON "SupplierCredit"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierCredit_companyId_folio_key" ON "SupplierCredit"("companyId", "folio");

-- CreateIndex
CREATE INDEX "SupplierPayment_companyId_date_idx" ON "SupplierPayment"("companyId", "date");

-- CreateIndex
CREATE INDEX "SupplierPayment_companyId_supplierId_idx" ON "SupplierPayment"("companyId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPayment_companyId_folio_key" ON "SupplierPayment"("companyId", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPayment_id_companyId_key" ON "SupplierPayment"("id", "companyId");

-- CreateIndex
CREATE INDEX "SupplierPaymentLine_invoiceId_idx" ON "SupplierPaymentLine"("invoiceId");

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_supplierTermId_companyId_fkey" FOREIGN KEY ("supplierTermId", "companyId") REFERENCES "PaymentTerm"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierInvoice" ADD CONSTRAINT "SupplierInvoice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierInvoice" ADD CONSTRAINT "SupplierInvoice_purchaseId_companyId_fkey" FOREIGN KEY ("purchaseId", "companyId") REFERENCES "Purchase"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierInvoice" ADD CONSTRAINT "SupplierInvoice_supplierId_companyId_fkey" FOREIGN KEY ("supplierId", "companyId") REFERENCES "Contact"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierInvoiceReceipt" ADD CONSTRAINT "SupplierInvoiceReceipt_invoiceId_companyId_fkey" FOREIGN KEY ("invoiceId", "companyId") REFERENCES "SupplierInvoice"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierInvoiceReceipt" ADD CONSTRAINT "SupplierInvoiceReceipt_receiptId_companyId_fkey" FOREIGN KEY ("receiptId", "companyId") REFERENCES "Receipt"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCredit" ADD CONSTRAINT "SupplierCredit_invoiceId_companyId_fkey" FOREIGN KEY ("invoiceId", "companyId") REFERENCES "SupplierInvoice"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_supplierId_companyId_fkey" FOREIGN KEY ("supplierId", "companyId") REFERENCES "Contact"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPaymentLine" ADD CONSTRAINT "SupplierPaymentLine_paymentId_companyId_fkey" FOREIGN KEY ("paymentId", "companyId") REFERENCES "SupplierPayment"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPaymentLine" ADD CONSTRAINT "SupplierPaymentLine_invoiceId_companyId_fkey" FOREIGN KEY ("invoiceId", "companyId") REFERENCES "SupplierInvoice"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Entre las vigentes: una cancelada libera sus folios.
CREATE UNIQUE INDEX "SupplierInvoice_reference_key" ON "SupplierInvoice"("companyId", "supplierId", "reference") WHERE "status" <> 'CANCELLED';
CREATE UNIQUE INDEX "SupplierInvoice_uuid_key" ON "SupplierInvoice"("companyId", "uuid") WHERE "status" <> 'CANCELLED';
