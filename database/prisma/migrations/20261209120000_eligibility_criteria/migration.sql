-- CreateTable
CREATE TABLE "eligibility_criteria" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "threshold" TEXT,
    "description" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "eligibility_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_eligibility_checks" (
    "id" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "criterionId" UUID NOT NULL,
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "checkedByUserId" UUID,
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_eligibility_checks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "eligibility_criteria_active_displayOrder_createdAt_idx" ON "eligibility_criteria"("active", "displayOrder", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "application_eligibility_checks_applicationId_criterionId_key" ON "application_eligibility_checks"("applicationId", "criterionId");

-- CreateIndex
CREATE INDEX "application_eligibility_checks_applicationId_idx" ON "application_eligibility_checks"("applicationId");

-- CreateIndex
CREATE INDEX "application_eligibility_checks_criterionId_idx" ON "application_eligibility_checks"("criterionId");

-- AddForeignKey
ALTER TABLE "application_eligibility_checks" ADD CONSTRAINT "application_eligibility_checks_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "assistance_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_eligibility_checks" ADD CONSTRAINT "application_eligibility_checks_criterionId_fkey" FOREIGN KEY ("criterionId") REFERENCES "eligibility_criteria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_eligibility_checks" ADD CONSTRAINT "application_eligibility_checks_checkedByUserId_fkey" FOREIGN KEY ("checkedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
