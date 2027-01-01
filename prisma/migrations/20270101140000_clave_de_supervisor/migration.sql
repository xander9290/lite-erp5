-- CreateTable
CREATE TABLE "SupervisorKey" (
    "membershipId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "hash" TEXT,
    "fails" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),

    CONSTRAINT "SupervisorKey_pkey" PRIMARY KEY ("membershipId")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupervisorKey_membershipId_companyId_key" ON "SupervisorKey"("membershipId", "companyId");

-- AddForeignKey
ALTER TABLE "SupervisorKey" ADD CONSTRAINT "SupervisorKey_membershipId_companyId_fkey" FOREIGN KEY ("membershipId", "companyId") REFERENCES "Membership"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

