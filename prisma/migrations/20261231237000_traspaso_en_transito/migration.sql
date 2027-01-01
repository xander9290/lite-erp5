-- AlterEnum
ALTER TYPE "StockDocumentStatus" ADD VALUE 'SENT';

-- AlterTable
ALTER TABLE "StockDocument" ADD COLUMN     "receivedAt" TIMESTAMP(3);

