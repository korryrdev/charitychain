-- Add REJECTED status and clerk discrepancy escalation fields to physical_donation_declarations
ALTER TYPE "PhysicalDeclarationStatus" ADD VALUE IF NOT EXISTS 'REJECTED';

ALTER TABLE "physical_donation_declarations"
  ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT,
  ADD COLUMN IF NOT EXISTS "rejectedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rejectedByUserId" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'physical_donation_declarations_rejectedByUserId_fkey'
  ) THEN
    ALTER TABLE "physical_donation_declarations"
      ADD CONSTRAINT "physical_donation_declarations_rejectedByUserId_fkey"
      FOREIGN KEY ("rejectedByUserId") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
