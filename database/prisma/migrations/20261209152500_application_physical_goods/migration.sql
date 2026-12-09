-- AlterEnum
ALTER TYPE "AssistanceApplicationType" ADD VALUE IF NOT EXISTS 'GOODS';

-- AlterTable
ALTER TABLE "assistance_applications" ADD COLUMN IF NOT EXISTS "requestedItems" JSONB;
