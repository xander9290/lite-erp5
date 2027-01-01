-- AlterTable
ALTER TABLE "Modifier" ADD COLUMN     "ingredientId" TEXT,
ADD COLUMN     "quantity" DECIMAL(18,4);

-- CreateTable
CREATE TABLE "RecipeLine" (
    "companyId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "RecipeLine_pkey" PRIMARY KEY ("productId","ingredientId")
);

-- CreateIndex
CREATE INDEX "RecipeLine_ingredientId_idx" ON "RecipeLine"("ingredientId");

-- CreateIndex
CREATE INDEX "Modifier_ingredientId_idx" ON "Modifier"("ingredientId");

-- AddForeignKey
ALTER TABLE "RecipeLine" ADD CONSTRAINT "RecipeLine_productId_companyId_fkey" FOREIGN KEY ("productId", "companyId") REFERENCES "Product"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeLine" ADD CONSTRAINT "RecipeLine_ingredientId_companyId_fkey" FOREIGN KEY ("ingredientId", "companyId") REFERENCES "Product"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Modifier" ADD CONSTRAINT "Modifier_ingredientId_companyId_fkey" FOREIGN KEY ("ingredientId", "companyId") REFERENCES "Product"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

