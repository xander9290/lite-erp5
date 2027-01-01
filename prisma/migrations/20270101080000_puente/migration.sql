-- CreateEnum
CREATE TYPE "DeviceType" AS ENUM ('PRINTER', 'SCALE');

-- CreateEnum
CREATE TYPE "PrintUse" AS ENUM ('KITCHEN', 'BAR', 'BILL');

-- CreateEnum
CREATE TYPE "JobType" AS ENUM ('PRINT', 'DRAWER', 'WEIGH');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'TAKEN', 'DONE', 'CANCELLED');

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "labelFormat" TEXT;

-- AlterTable
ALTER TABLE "Register" ADD COLUMN     "hasDrawer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "printerId" TEXT,
ADD COLUMN     "scaleId" TEXT;

-- CreateTable
CREATE TABLE "Bridge" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyHash" TEXT,
    "seenAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bridge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "bridgeId" TEXT NOT NULL,
    "type" "DeviceType" NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "columns" INTEGER NOT NULL DEFAULT 48,
    "uses" "PrintUse"[],
    "command" TEXT NOT NULL DEFAULT 'P',
    "baud" INTEGER NOT NULL DEFAULT 9600,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceJob" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "type" "JobType" NOT NULL,
    "title" TEXT NOT NULL,
    "data" BYTEA,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "result" TEXT,
    "error" TEXT,
    "nextAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "takenAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Bridge_keyHash_key" ON "Bridge"("keyHash");

-- CreateIndex
CREATE UNIQUE INDEX "Bridge_companyId_name_key" ON "Bridge"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Bridge_id_companyId_key" ON "Bridge"("id", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Device_companyId_name_key" ON "Device"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Device_id_companyId_key" ON "Device"("id", "companyId");

-- CreateIndex
CREATE INDEX "DeviceJob_deviceId_status_idx" ON "DeviceJob"("deviceId", "status");

-- AddForeignKey
ALTER TABLE "Bridge" ADD CONSTRAINT "Bridge_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bridge" ADD CONSTRAINT "Bridge_branchId_companyId_fkey" FOREIGN KEY ("branchId", "companyId") REFERENCES "Branch"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_bridgeId_companyId_fkey" FOREIGN KEY ("bridgeId", "companyId") REFERENCES "Bridge"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceJob" ADD CONSTRAINT "DeviceJob_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceJob" ADD CONSTRAINT "DeviceJob_deviceId_companyId_fkey" FOREIGN KEY ("deviceId", "companyId") REFERENCES "Device"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Register" ADD CONSTRAINT "Register_printerId_companyId_fkey" FOREIGN KEY ("printerId", "companyId") REFERENCES "Device"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Register" ADD CONSTRAINT "Register_scaleId_companyId_fkey" FOREIGN KEY ("scaleId", "companyId") REFERENCES "Device"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

