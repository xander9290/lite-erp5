-- AlterTable
ALTER TABLE "TripStop" ADD COLUMN     "notes" TEXT,
ADD COLUMN     "transferId" TEXT,
ALTER COLUMN "saleId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "TripStop_transferId_idx" ON "TripStop"("transferId");

-- CreateIndex
CREATE UNIQUE INDEX "TripStop_tripId_transferId_key" ON "TripStop"("tripId", "transferId");

-- AddForeignKey
ALTER TABLE "TripStop" ADD CONSTRAINT "TripStop_transferId_companyId_fkey" FOREIGN KEY ("transferId", "companyId") REFERENCES "StockDocument"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Cada parada lleva un pedido o un traspaso.
ALTER TABLE "TripStop" ADD CONSTRAINT "TripStop_cargo_check" CHECK (num_nonnulls("saleId", "transferId") = 1);
