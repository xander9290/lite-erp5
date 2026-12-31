-- CreateEnum
CREATE TYPE "ShippingType" AS ENUM ('IN_STORE', 'PICKUP', 'LOCAL', 'FOREIGN');

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "deliverTo" JSONB,
ADD COLUMN     "deliveryAddressId" TEXT,
ADD COLUMN     "shippingMethodId" TEXT;

-- CreateTable
CREATE TABLE "ShippingMethod" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ShippingType" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShippingMethod_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShippingMethod_companyId_name_key" ON "ShippingMethod"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ShippingMethod_id_companyId_key" ON "ShippingMethod"("id", "companyId");

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_shippingMethodId_companyId_fkey" FOREIGN KEY ("shippingMethodId", "companyId") REFERENCES "ShippingMethod"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_deliveryAddressId_fkey" FOREIGN KEY ("deliveryAddressId") REFERENCES "ContactAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShippingMethod" ADD CONSTRAINT "ShippingMethod_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

