-- AlterTable
ALTER TABLE "StockMinimum" ADD COLUMN     "location" TEXT NOT NULL DEFAULT '',
ALTER COLUMN "minimum" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Warehouse" ADD COLUMN     "usesLocations" BOOLEAN NOT NULL DEFAULT false;

