-- CreateEnum
CREATE TYPE "VehicleServiceType" AS ENUM ('PREVENTIVE', 'CORRECTIVE', 'TIRES', 'INSPECTION', 'OTHER');

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "odometer" INTEGER;

-- CreateTable
CREATE TABLE "VehicleService" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "type" "VehicleServiceType" NOT NULL,
    "description" TEXT NOT NULL,
    "odometer" INTEGER,
    "supplierId" TEXT,
    "reference" TEXT,
    "cost" DECIMAL(18,2),
    "nextDate" DATE,
    "nextOdometer" INTEGER,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VehicleService_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VehicleService_companyId_date_idx" ON "VehicleService"("companyId", "date");

-- CreateIndex
CREATE INDEX "VehicleService_vehicleId_type_date_idx" ON "VehicleService"("vehicleId", "type", "date");

-- AddForeignKey
ALTER TABLE "VehicleService" ADD CONSTRAINT "VehicleService_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleService" ADD CONSTRAINT "VehicleService_vehicleId_companyId_fkey" FOREIGN KEY ("vehicleId", "companyId") REFERENCES "Vehicle"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleService" ADD CONSTRAINT "VehicleService_supplierId_companyId_fkey" FOREIGN KEY ("supplierId", "companyId") REFERENCES "Contact"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

