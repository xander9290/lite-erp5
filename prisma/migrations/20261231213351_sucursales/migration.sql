-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "allBranches" BOOLEAN NOT NULL DEFAULT false;
-- Quien ya tenía acceso lo conserva completo.
UPDATE "Membership" SET "allBranches" = true;

-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "branchId" TEXT;

-- CreateTable
CREATE TABLE "Branch" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "zip" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Branch_pkey" PRIMARY KEY ("id")
);

-- Cada empresa empieza con una sucursal, dueña de sus almacenes.
INSERT INTO "Branch" ("id", "companyId", "name", "code", "updatedAt")
SELECT gen_random_uuid()::text, "id", 'Matriz', 'MTZ', CURRENT_TIMESTAMP FROM "Company";

-- AlterTable
ALTER TABLE "Warehouse" ADD COLUMN     "branchId" TEXT;
UPDATE "Warehouse" w SET "branchId" = b."id" FROM "Branch" b WHERE b."companyId" = w."companyId";
ALTER TABLE "Warehouse" ALTER COLUMN "branchId" SET NOT NULL;

-- CreateTable
CREATE TABLE "_BranchToMembership" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_BranchToMembership_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "Branch_companyId_name_key" ON "Branch"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_companyId_code_key" ON "Branch"("companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_id_companyId_key" ON "Branch"("id", "companyId");

-- CreateIndex
CREATE INDEX "_BranchToMembership_B_index" ON "_BranchToMembership"("B");

-- AddForeignKey
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Warehouse" ADD CONSTRAINT "Warehouse_branchId_companyId_fkey" FOREIGN KEY ("branchId", "companyId") REFERENCES "Branch"("id", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_BranchToMembership" ADD CONSTRAINT "_BranchToMembership_A_fkey" FOREIGN KEY ("A") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_BranchToMembership" ADD CONSTRAINT "_BranchToMembership_B_fkey" FOREIGN KEY ("B") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

