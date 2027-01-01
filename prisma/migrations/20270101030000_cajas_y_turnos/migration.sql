-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "shiftId" TEXT;

-- CreateTable
CREATE TABLE "Register" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Register_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "registerId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "cashierId" TEXT NOT NULL,
    "openingCash" DECIMAL(18,2) NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "collected" DECIMAL(18,2),
    "refunded" DECIMAL(18,2),
    "deposited" DECIMAL(18,2),
    "withdrawn" DECIMAL(18,2),
    "countedCash" DECIMAL(18,2),
    "difference" DECIMAL(18,2),
    "differenceReason" TEXT,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashMove" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "CashMove_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Register_companyId_name_key" ON "Register"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Register_id_companyId_key" ON "Register"("id", "companyId");

-- CreateIndex
CREATE INDEX "Shift_registerId_closedAt_idx" ON "Shift"("registerId", "closedAt");

-- CreateIndex
CREATE INDEX "Shift_companyId_cashierId_closedAt_idx" ON "Shift"("companyId", "cashierId", "closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Shift_companyId_folio_key" ON "Shift"("companyId", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "Shift_id_companyId_key" ON "Shift"("id", "companyId");

-- CreateIndex
CREATE INDEX "CashMove_shiftId_idx" ON "CashMove"("shiftId");

-- CreateIndex
CREATE INDEX "Payment_shiftId_idx" ON "Payment"("shiftId");

-- AddForeignKey
ALTER TABLE "Register" ADD CONSTRAINT "Register_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Register" ADD CONSTRAINT "Register_warehouseId_companyId_fkey" FOREIGN KEY ("warehouseId", "companyId") REFERENCES "Warehouse"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_registerId_companyId_fkey" FOREIGN KEY ("registerId", "companyId") REFERENCES "Register"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_warehouseId_companyId_fkey" FOREIGN KEY ("warehouseId", "companyId") REFERENCES "Warehouse"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMove" ADD CONSTRAINT "CashMove_shiftId_companyId_fkey" FOREIGN KEY ("shiftId", "companyId") REFERENCES "Shift"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMove" ADD CONSTRAINT "CashMove_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_shiftId_companyId_fkey" FOREIGN KEY ("shiftId", "companyId") REFERENCES "Shift"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

