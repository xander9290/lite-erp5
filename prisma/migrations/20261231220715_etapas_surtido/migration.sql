-- AlterEnum
ALTER TYPE "DeliveryStage" ADD VALUE 'CHECKED' BEFORE 'ON_ROUTE';

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "checkedAt" TIMESTAMP(3),
ADD COLUMN     "checkedById" TEXT,
ADD COLUMN     "pickSteps" INTEGER;

-- AlterTable
ALTER TABLE "Warehouse" ADD COLUMN     "pickSteps" INTEGER NOT NULL DEFAULT 1;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Lo ya confirmado sigue como estaba: mostrador en una etapa y lo demás en tres.
UPDATE "Sale" SET "pickSteps" = CASE WHEN "stage" = 'DELIVERED' AND "pickedAt" IS NULL THEN 1 ELSE 3 END
WHERE "stage" IS NOT NULL;
