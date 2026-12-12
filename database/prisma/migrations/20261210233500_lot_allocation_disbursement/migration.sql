-- Allow LotAllocation rows to track FIFO money pool deductions for both MalkiaCase and student AssistanceApplication Disbursement records.
ALTER TABLE "allocations"
  ALTER COLUMN "caseId" DROP NOT NULL;

ALTER TABLE "allocations"
  ADD COLUMN IF NOT EXISTS "disbursementId" UUID;

CREATE INDEX IF NOT EXISTS "allocations_disbursementId_idx"
  ON "allocations"("disbursementId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'allocations_disbursementId_fkey'
  ) THEN
    ALTER TABLE "allocations"
      ADD CONSTRAINT "allocations_disbursementId_fkey"
      FOREIGN KEY ("disbursementId") REFERENCES "disbursements"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'allocations_target_check'
  ) THEN
    ALTER TABLE "allocations"
      ADD CONSTRAINT "allocations_target_check"
      CHECK ("caseId" IS NOT NULL OR "disbursementId" IS NOT NULL);
  END IF;
END $$;
