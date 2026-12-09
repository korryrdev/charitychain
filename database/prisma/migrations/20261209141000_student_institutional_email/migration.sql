-- AlterTable
ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "institutionalEmail" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "students_institutionalEmail_key" ON "students"("institutionalEmail");
