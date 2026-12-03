-- CreateEnum
CREATE TYPE "PhysicalDeclarationStatus" AS ENUM ('OPEN', 'VERIFIED', 'CANCELLED');

-- CreateTable
CREATE TABLE "physical_donation_declarations" (
    "id" UUID NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "donorUserId" UUID NOT NULL,
    "donorName" TEXT NOT NULL,
    "donorPhoneEncrypted" TEXT NOT NULL,
    "donorPhoneHash" TEXT NOT NULL,
    "donorPhoneLast4" TEXT NOT NULL,
    "kind" "PhysicalDonationKind" NOT NULL,
    "lines" JSONB NOT NULL,
    "status" "PhysicalDeclarationStatus" NOT NULL DEFAULT 'OPEN',
    "physicalDonationId" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "physical_donation_declarations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "physical_donation_declarations_referenceCode_key" ON "physical_donation_declarations"("referenceCode");

-- CreateIndex
CREATE UNIQUE INDEX "physical_donation_declarations_physicalDonationId_key" ON "physical_donation_declarations"("physicalDonationId");

-- CreateIndex
CREATE INDEX "physical_donation_declarations_status_expiresAt_createdAt_idx" ON "physical_donation_declarations"("status", "expiresAt", "createdAt");

-- CreateIndex
CREATE INDEX "physical_donation_declarations_donorUserId_createdAt_idx" ON "physical_donation_declarations"("donorUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "physical_donation_declarations" ADD CONSTRAINT "physical_donation_declarations_donorUserId_fkey" FOREIGN KEY ("donorUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physical_donation_declarations" ADD CONSTRAINT "physical_donation_declarations_physicalDonationId_fkey" FOREIGN KEY ("physicalDonationId") REFERENCES "physical_donations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
