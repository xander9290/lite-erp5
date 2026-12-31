-- DropIndex
DROP INDEX "Category_companyId_name_key";

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "parentId" TEXT;

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "paymentTermId" TEXT;

-- CreateTable
CREATE TABLE "PaymentTerm" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "days" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentTerm_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTerm_companyId_name_key" ON "PaymentTerm"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTerm_id_companyId_key" ON "PaymentTerm"("id", "companyId");

-- Plazos iniciales de cada empresa, más los días que ya tenían sus contactos.
INSERT INTO "PaymentTerm" ("id", "companyId", "name", "days", "updatedAt")
SELECT gen_random_uuid()::text, "companyId", CASE "days" WHEN 0 THEN 'Contado' WHEN 1 THEN '1 día' ELSE "days" || ' días' END, "days", CURRENT_TIMESTAMP
FROM (
  SELECT "id" AS "companyId", unnest(ARRAY[0, 15, 30]) AS "days" FROM "Company"
  UNION
  SELECT "companyId", "creditDays" FROM "Contact"
) AS t;

UPDATE "Contact" AS c SET "paymentTermId" = t."id"
FROM "PaymentTerm" AS t
WHERE t."companyId" = c."companyId" AND t."days" = c."creditDays" AND c."creditDays" > 0;

ALTER TABLE "Contact" DROP COLUMN "creditDays";

-- CreateIndex
CREATE UNIQUE INDEX "Category_companyId_parentId_name_key" ON "Category"("companyId", "parentId", "name") NULLS NOT DISTINCT;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_paymentTermId_companyId_fkey" FOREIGN KEY ("paymentTermId", "companyId") REFERENCES "PaymentTerm"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTerm" ADD CONSTRAINT "PaymentTerm_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_parentId_companyId_fkey" FOREIGN KEY ("parentId", "companyId") REFERENCES "Category"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

