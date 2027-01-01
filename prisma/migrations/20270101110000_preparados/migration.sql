-- AlterEnum
ALTER TYPE "StockDocumentType" ADD VALUE 'PREPARE';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "recipeYield" DECIMAL(18,4) NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "StockDocumentLine" ADD COLUMN     "produced" BOOLEAN NOT NULL DEFAULT false;

