-- CreateEnum
CREATE TYPE "DeliveryStage" AS ENUM ('TO_PICK', 'PICKED', 'DELIVERED');

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "deliveredById" TEXT,
ADD COLUMN     "deliveryNotes" TEXT,
ADD COLUMN     "pickedAt" TIMESTAMP(3),
ADD COLUMN     "pickedById" TEXT,
ADD COLUMN     "receivedBy" TEXT,
ADD COLUMN     "stage" "DeliveryStage";

-- CreateIndex
CREATE INDEX "Sale_companyId_stage_idx" ON "Sale"("companyId", "stage");

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_pickedById_fkey" FOREIGN KEY ("pickedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_deliveredById_fkey" FOREIGN KEY ("deliveredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Lo ya confirmado se da por entregado.
UPDATE "Sale" SET "stage" = 'DELIVERED' WHERE "status" = 'CONFIRMED';
