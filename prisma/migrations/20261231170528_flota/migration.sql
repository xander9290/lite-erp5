-- CreateTable
CREATE TABLE "Vehicle" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "plates" TEXT NOT NULL,
    "brand" TEXT,
    "model" TEXT,
    "year" INTEGER,
    "maxLoadKg" INTEGER,
    "driverId" TEXT,
    "satConfig" TEXT,
    "grossTons" DECIMAL(8,2),
    "permitType" TEXT,
    "permitNumber" TEXT,
    "insurer" TEXT,
    "policyNumber" TEXT,
    "policyExpiresAt" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Driver" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "taxId" TEXT,
    "licenseNumber" TEXT,
    "licenseType" TEXT,
    "licenseExpiresAt" DATE,
    "membershipId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Driver_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_companyId_plates_key" ON "Vehicle"("companyId", "plates");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_id_companyId_key" ON "Vehicle"("id", "companyId");

-- CreateIndex
CREATE INDEX "Driver_companyId_name_idx" ON "Driver"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_membershipId_companyId_key" ON "Driver"("membershipId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_id_companyId_key" ON "Driver"("id", "companyId");

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_driverId_companyId_fkey" FOREIGN KEY ("driverId", "companyId") REFERENCES "Driver"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Driver" ADD CONSTRAINT "Driver_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Driver" ADD CONSTRAINT "Driver_membershipId_companyId_fkey" FOREIGN KEY ("membershipId", "companyId") REFERENCES "Membership"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

