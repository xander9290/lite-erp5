-- CreateEnum
CREATE TYPE "FederalRoad" AS ENUM ('NO_FEDERAL', 'UP_TO_30', 'OVER_30');

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "departTime" TEXT,
ADD COLUMN     "federalRoad" "FederalRoad";

-- AlterTable
ALTER TABLE "TripStop" ADD COLUMN     "arrivalTime" TEXT,
ADD COLUMN     "km" DECIMAL(8,2);

