-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "driverId" TEXT,
ADD COLUMN     "leftAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Bill_driverId_idx" ON "Bill"("driverId");

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_driverId_companyId_fkey" FOREIGN KEY ("driverId", "companyId") REFERENCES "Driver"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

