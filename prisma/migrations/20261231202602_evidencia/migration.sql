-- AlterTable
ALTER TABLE "TripStop" ADD COLUMN     "location" JSONB,
ADD COLUMN     "photo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "signature" BOOLEAN NOT NULL DEFAULT false;

