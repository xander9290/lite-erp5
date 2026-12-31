-- CreateEnum
CREATE TYPE "AddressKind" AS ENUM ('FISCAL', 'DELIVERY', 'BOTH');

-- AlterTable
ALTER TABLE "ContactAddress" ADD COLUMN     "kind" "AddressKind" NOT NULL DEFAULT 'DELIVERY';

-- Las que ya existían son de entrega, salvo la primera de cada contacto que se llame "fiscal".
UPDATE "ContactAddress" SET "kind" = 'FISCAL'
WHERE "id" IN (
  SELECT DISTINCT ON ("contactId") "id" FROM "ContactAddress"
  WHERE "label" ILIKE '%fiscal%' ORDER BY "contactId", "position"
);

ALTER TABLE "ContactAddress" ALTER COLUMN "kind" DROP DEFAULT;
