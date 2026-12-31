-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('DRAFT', 'ON_ROUTE', 'DONE', 'CANCELLED');

-- AlterEnum
ALTER TYPE "DeliveryStage" ADD VALUE 'ON_ROUTE' BEFORE 'DELIVERED';

-- CreateTable
CREATE TABLE "Trip" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "folio" TEXT NOT NULL,
    "status" "TripStatus" NOT NULL DEFAULT 'DRAFT',
    "vehicleId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "departedAt" TIMESTAMP(3),
    "departOdometer" INTEGER,
    "returnedAt" TIMESTAMP(3),
    "returnOdometer" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripStop" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "delivered" BOOLEAN,
    "visitedAt" TIMESTAMP(3),
    "receivedBy" TEXT,
    "reason" TEXT,

    CONSTRAINT "TripStop_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Trip_companyId_date_idx" ON "Trip"("companyId", "date");

-- CreateIndex
CREATE INDEX "Trip_vehicleId_status_idx" ON "Trip"("vehicleId", "status");

-- CreateIndex
CREATE INDEX "Trip_driverId_status_idx" ON "Trip"("driverId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Trip_companyId_folio_key" ON "Trip"("companyId", "folio");

-- CreateIndex
CREATE UNIQUE INDEX "Trip_id_companyId_key" ON "Trip"("id", "companyId");

-- CreateIndex
CREATE INDEX "TripStop_saleId_idx" ON "TripStop"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "TripStop_tripId_saleId_key" ON "TripStop"("tripId", "saleId");

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_vehicleId_companyId_fkey" FOREIGN KEY ("vehicleId", "companyId") REFERENCES "Vehicle"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_driverId_companyId_fkey" FOREIGN KEY ("driverId", "companyId") REFERENCES "Driver"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripStop" ADD CONSTRAINT "TripStop_tripId_companyId_fkey" FOREIGN KEY ("tripId", "companyId") REFERENCES "Trip"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripStop" ADD CONSTRAINT "TripStop_saleId_companyId_fkey" FOREIGN KEY ("saleId", "companyId") REFERENCES "Sale"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

