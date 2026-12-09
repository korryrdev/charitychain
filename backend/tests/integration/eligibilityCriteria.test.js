import { prisma } from '@charitychain/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '../../src/constants/permissions.js';
import { authService } from '../../src/modules/auth/auth.service.js';
import { universityRecordsService } from '../../src/modules/universityRecords/universityRecords.service.js';
import { eligibilityCriteriaService } from '../../src/modules/vetting/eligibilityCriteria.service.js';
import { administrationRepository } from '../../src/modules/administration/administration.repository.js';

const run = Date.now();
let adminUser;
let reviewerUser;
let studentUser;
let student;
let semester;
let application;
const createdCriteriaIds = [];

const adminAuth = () => ({
  user: adminUser,
  permissions: [
    PERMISSIONS.SYSTEM_ADMINISTER,
    PERMISSIONS.POLICY_MANAGE,
    PERMISSIONS.VETTING_POLICY_MANAGE,
    PERMISSIONS.STUDENT_RECORD_MANAGE,
    PERMISSIONS.STUDENT_RECORD_READ_ALL,
  ],
});

const reviewerAuth = () => ({
  user: reviewerUser,
  permissions: [PERMISSIONS.APPLICATION_REVIEW, PERMISSIONS.APPLICATION_APPROVE],
});

beforeAll(async () => {
  adminUser = (
    await authService.register({
      name: 'Criteria Admin',
      email: `criteria-admin-${run}@example.test`,
      password: 'Eligibility-Strong-Password-42!',
    })
  ).user;
  reviewerUser = (
    await authService.register({
      name: 'Criteria Reviewer',
      email: `criteria-reviewer-${run}@example.test`,
      password: 'Eligibility-Strong-Password-42!',
    })
  ).user;
  studentUser = (
    await authService.register({
      name: 'Eligibility Test Student',
      email: `criteria-student-${run}@example.test`,
      password: 'Eligibility-Strong-Password-42!',
    })
  ).user;
  semester = await prisma.academicSemester.findFirstOrThrow({ where: { active: true } });
  student = await prisma.student.create({
    data: {
      userId: studentUser.id,
      registrationNumber: `CT999/${String(run).slice(-6)}/26`,
      fullName: 'Eligibility Test Student',
      programme: 'BSc Computer Science',
      school: 'SCI',
      yearOfStudy: 2,
      academicStatus: 'ACTIVE',
      simulationProfile: 'CHRONIC_HIGH_BALANCE',
      admittedAt: new Date('2024-09-01T00:00:00Z'),
      expectedGraduation: new Date('2028-09-01T00:00:00Z'),
    },
  });
  application = await prisma.assistanceApplication.create({
    data: {
      reference: `APP-CRIT-${run}`,
      studentId: student.id,
      semesterId: semester.id,
      type: 'TUITION',
      requestedAmount: 5000,
      reason: 'Tuition assistance test application',
      status: 'SUBMITTED',
      outstandingBalanceSnapshot: 15000,
    },
  });
});

afterAll(async () => {
  if (application?.id) {
    await prisma.applicationEligibilityCheck.deleteMany({ where: { applicationId: application.id } });
    await prisma.assistanceApplication.deleteMany({ where: { id: application.id } });
  }
  if (student?.id) {
    await prisma.student.deleteMany({ where: { id: student.id } });
  }
  if (createdCriteriaIds.length) {
    await prisma.eligibilityCriterion.deleteMany({ where: { id: { in: createdCriteriaIds } } });
  }
  const userIds = [adminUser?.id, reviewerUser?.id, studentUser?.id].filter(Boolean);
  if (userIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
});

describe('admin eligibility criteria & committee checklist', () => {
  it('lets administrators define criteria and committee reviewers tick checkboxes per application', async () => {
    const feeCriterion = await eligibilityCriteriaService.createCriterion(adminAuth(), {
      title: `Fees not paid by parents or guardians ${run}`,
      category: 'Guardian & Family Circumstances',
      threshold: 'No active parent/guardian fee contribution',
      description: 'Confirm via fee statement or guardian declaration.',
      required: true,
    });
    createdCriteriaIds.push(feeCriterion.id);

    const unusedCriterion = await eligibilityCriteriaService.createCriterion(adminAuth(), {
      title: `Unused supporting check ${run}`,
      category: 'WELFARE',
      required: false,
    });
    createdCriteriaIds.push(unusedCriterion.id);

    // Duplicate title rejected cleanly
    await expect(
      eligibilityCriteriaService.createCriterion(adminAuth(), {
        title: `Fees not paid by parents or guardians ${run}`,
        category: 'FAMILY_SUPPORT',
      })
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    // Committee reads active checklist
    const before = await eligibilityCriteriaService.getApplicationChecklist(reviewerAuth(), application.id);
    const feeEntry = before.items.find((entry) => entry.criterionId === feeCriterion.id);
    expect(feeEntry).toMatchObject({
      title: `Fees not paid by parents or guardians ${run}`,
      required: true,
      checked: false,
    });

    // Committee checks off the mandatory criterion
    const saved = await eligibilityCriteriaService.saveApplicationChecklist(reviewerAuth(), application.id, [
      { criterionId: feeCriterion.id, checked: true, notes: 'Verified with fee slip' },
    ]);
    const savedFee = saved.items.find((entry) => entry.criterionId === feeCriterion.id);
    expect(savedFee).toMatchObject({
      checked: true,
      notes: 'Verified with fee slip',
      checkedBy: { id: reviewerUser.id, name: 'Criteria Reviewer' },
    });

    // Owning student can view their own application's committee checklist assessment
    const studentView = await eligibilityCriteriaService.getApplicationChecklist(
      { user: { id: studentUser.id }, permissions: ['application:read:self'] },
      application.id
    );
    expect(studentView.items.find((entry) => entry.criterionId === feeCriterion.id)?.checked).toBe(true);

    // Another unrelated student cannot read this checklist
    await expect(
      eligibilityCriteriaService.getApplicationChecklist(
        { user: { id: '00000000-0000-0000-0000-000000000099' }, permissions: ['application:read:self'] },
        application.id
      )
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // Admin overview surfaces committee decisions & checked criteria
    const adminOverview = await administrationRepository.overview();
    const overviewEntry = adminOverview.committeeDecisions.find((d) => d.applicationId === application.id);
    expect(overviewEntry).toBeTruthy();
    expect(overviewEntry.checkedCount).toBe(1);
    expect(overviewEntry.criteriaEvaluated.some((c) => c.criterionId === feeCriterion.id && c.checked)).toBe(true);

    // Criterion with recorded committee check cannot be deleted — must be paused instead
    await expect(eligibilityCriteriaService.deleteCriterion(adminAuth(), feeCriterion.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    const paused = await eligibilityCriteriaService.updateCriterion(adminAuth(), feeCriterion.id, { active: false });
    expect(paused.active).toBe(false);

    // Unused criterion can be deleted cleanly
    await expect(eligibilityCriteriaService.deleteCriterion(adminAuth(), unusedCriterion.id)).resolves.toEqual({
      id: unusedCriterion.id,
      deleted: true,
    });

    // Updating institutional fee & guardian profile flows directly into student evidence for committee review
    await universityRecordsService.updateInstitutionalRecord(adminAuth(), student.id, {
      feePayerType: 'GUARDIAN',
      guardianName: 'Mary Test Guardian',
      guardianRelationship: 'Aunt',
      guardianSupportStatus: 'Unable to cover balance',
      financialRecord: {
        invoicedAmount: 45000,
        paidAmount: 15000,
        aidAmount: 0,
      },
      payment: {
        amount: 15000,
        source: 'FAMILY',
        description: 'Partial guardian fee payment',
      },
    });

    const evidence = await eligibilityCriteriaService.getApplicationStudentEvidence(reviewerAuth(), application.id);
    expect(evidence.student).toMatchObject({
      fullName: 'Eligibility Test Student',
      academicStatus: 'ACTIVE',
      feePayerType: 'GUARDIAN',
      guardianName: 'Mary Test Guardian',
    });
    expect(evidence.fees.currentSemesterRecord).toMatchObject({
      invoicedAmount: 45000,
      paidAmount: 15000,
      outstandingBalance: 30000,
    });
    expect(evidence.guardianAndPayments.totalsBySource.FAMILY).toBe(15000);
  }, 30_000);
});
