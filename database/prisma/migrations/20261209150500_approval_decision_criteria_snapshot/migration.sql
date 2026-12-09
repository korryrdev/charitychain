-- AlterTable
ALTER TABLE "approval_decisions" ADD COLUMN IF NOT EXISTS "criteriaSnapshot" JSONB;
