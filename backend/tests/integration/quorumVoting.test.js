import { prisma } from '@charitychain/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '../../src/constants/permissions.js';
import { administrationRepository } from '../../src/modules/administration/administration.repository.js';
import { applicationsService } from '../../src/modules/applications/applications.service.js';
import { approvalsService } from '../../src/modules/approvals/approvals.service.js';
import { authService } from '../../src/modules/auth/auth.service.js';

const run = Date.now();
let studentUser;
let student;
let semester;
let criterion;
let chairMembership;
let treasurerMembership;
const createdApps = [];
const tempMembershipIds = [];
const tempUserIds = [];
const tempInventoryBatchIds = [];
const tempInventoryItemIds = [];
const tempInventoryCategoryIds = [];
const tempInventoryLocationIds = [];
const tempPhysicalDonationLineIds = [];
const tempPhysicalDonationIds = [];

const signerAuth = (user) => ({
  user,
  permissions: [PERMISSIONS.APPLICATION_REVIEW, PERMISSIONS.APPLICATION_APPROVE],
});

beforeAll(async () => {
  semester = await prisma.academicSemester.findFirstOrThrow({
    where: { active: true },
    orderBy: { startsAt: 'desc' },
  });

  studentUser = (
    await authService.register({
      name: 'Quorum Test Student',
      email: `quorum-student-${run}@example.test`,
      password: 'Quorum-Strong-Password-42!',
    })
  ).user;
  tempUserIds.push(studentUser.id);

  student = await prisma.student.create({
    data: {
      userId: studentUser.id,
      registrationNumber: `CT888/${String(run).slice(-6)}/26`,
      fullName: 'Quorum Test Student',
      programme: 'BSc Computer Science',
      school: 'SCI',
      yearOfStudy: 1,
      academicStatus: 'ACTIVE',
      simulationProfile: 'CHRONIC_HIGH_BALANCE',
      admittedAt: new Date('2026-09-01T00:00:00Z'),
      expectedGraduation: new Date('2030-06-30T00:00:00Z'),
    },
  });

  criterion = await prisma.eligibilityCriterion.create({
    data: {
      title: `Pending school fees quorum test ${run}`,
      category: 'FEES_AND_FINANCE',
      threshold: 'Outstanding balance > KES 5,000',
      required: true,
      active: true,
      displayOrder: 99,
    },
  });

  const now = new Date();
  const activeSeats = await prisma.committeeMembership.findMany({
    where: { status: 'ACTIVE', termStartsAt: { lte: now }, termEndsAt: { gt: now } },
    include: { user: true },
  });

  const ensureSeat = async (seat) => {
    const existing = activeSeats.find((m) => m.seat === seat && m.user.twoFactorEnabled && m.user.emailVerified);
    if (existing) return existing;
    const u = (
      await authService.register({
        name: `Quorum ${seat}`,
        email: `quorum-${seat.toLowerCase()}-${run}@example.test`,
        password: 'Quorum-Strong-Password-42!',
      })
    ).user;
    tempUserIds.push(u.id);
    await prisma.user.update({
      where: { id: u.id },
      data: { status: 'ACTIVE', emailVerified: true, twoFactorEnabled: true },
    });
    const m = await prisma.committeeMembership.create({
      data: {
        userId: u.id,
        seat,
        status: 'ACTIVE',
        appointedById: u.id,
        termStartsAt: new Date(Date.now() - 86_400_000),
        termEndsAt: new Date(Date.now() + 365 * 86_400_000),
      },
      include: { user: true },
    });
    tempMembershipIds.push(m.id);
    return m;
  };

  chairMembership = await ensureSeat('CHAIRPERSON');
  treasurerMembership = await ensureSeat('TREASURER');
}, 60_000);

afterAll(async () => {
  const appIds = createdApps.map((a) => a.id);
  if (appIds.length) {
    const rounds = await prisma.approvalRound.findMany({
      where: { applicationId: { in: appIds } },
      select: { id: true },
    });
    const roundIds = rounds.map((r) => r.id);
    if (roundIds.length) {
      await prisma.approvalDecision.deleteMany({ where: { roundId: { in: roundIds } } });
      await prisma.approvalRound.deleteMany({ where: { id: { in: roundIds } } });
    }
    await prisma.applicationEligibilityCheck.deleteMany({ where: { applicationId: { in: appIds } } });
    await prisma.assistanceApplicationHistory.deleteMany({ where: { applicationId: { in: appIds } } });
    await prisma.assistanceApplication.deleteMany({ where: { id: { in: appIds } } });
  }
  if (criterion?.id) {
    await prisma.eligibilityCriterion.deleteMany({ where: { id: criterion.id } });
  }
  if (student?.id) {
    await prisma.student.deleteMany({ where: { id: student.id } });
  }
  if (tempInventoryBatchIds.length) {
    await prisma.inventoryBatch.deleteMany({ where: { id: { in: tempInventoryBatchIds } } });
  }
  if (tempPhysicalDonationLineIds.length) {
    await prisma.physicalDonationLine.deleteMany({ where: { id: { in: tempPhysicalDonationLineIds } } });
  }
  if (tempPhysicalDonationIds.length) {
    await prisma.physicalDonation.deleteMany({ where: { id: { in: tempPhysicalDonationIds } } });
  }
  if (tempInventoryItemIds.length) {
    await prisma.inventoryItem.deleteMany({ where: { id: { in: tempInventoryItemIds } } });
  }
  if (tempInventoryCategoryIds.length) {
    await prisma.inventoryCategory.deleteMany({ where: { id: { in: tempInventoryCategoryIds } } });
  }
  if (tempInventoryLocationIds.length) {
    await prisma.inventoryLocation.deleteMany({ where: { id: { in: tempInventoryLocationIds } } });
  }
  if (tempMembershipIds.length) {
    await prisma.committeeMembershipHistory.deleteMany({ where: { membershipId: { in: tempMembershipIds } } });
    await prisma.committeeMembership.deleteMany({ where: { id: { in: tempMembershipIds } } });
  }
  if (tempUserIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: tempUserIds } } });
  }
}, 60_000);

describe('2-of-3 independent committee quorum voting', () => {
  it('requires 2 distinct committee members to approve, blocks duplicate votes, and shares anonymized seats with student + full seats with admin', async () => {
    const app = await prisma.assistanceApplication.create({
      data: {
        reference: `APP-QUORUM-OK-${run}`,
        studentId: student.id,
        semesterId: semester.id,
        type: 'UPKEEP',
        requestedAmount: 4500,
        reason: 'First-year upkeep assistance request.',
        status: 'SUBMITTED',
        outstandingBalanceSnapshot: 18500,
        submittedAt: new Date(),
        version: 1,
      },
    });
    createdApps.push(app);

    // 1st member votes APPROVE with 1 criterion checked
    const afterFirst = await approvalsService.castMemberVote(signerAuth(chairMembership.user), app.id, {
      decision: 'APPROVE',
      rationale: 'Verified student fee arrears; first-year student needs upkeep.',
      criteriaChecks: [{ criterionId: criterion.id, checked: true, notes: 'Verified live fee statement' }],
    });
    expect(afterFirst).toMatchObject({
      applicationStatus: 'AWAITING_APPROVALS',
      approvals: 1,
      declines: 0,
      outcome: 'OPEN',
      hasVoted: true,
      canVote: false,
    });
    expect(afterFirst.seats).toHaveLength(3);

    // Same member cannot vote twice
    await expect(
      approvalsService.castMemberVote(signerAuth(chairMembership.user), app.id, {
        decision: 'APPROVE',
        rationale: 'Trying to approve alone must be blocked.',
      })
    ).rejects.toMatchObject({ code: 'APPROVAL_DUPLICATE' });

    // 2nd independent member votes APPROVE -> auto-approves application
    const afterSecond = await approvalsService.castMemberVote(signerAuth(treasurerMembership.user), app.id, {
      decision: 'APPROVE',
      rationale: 'Concur independently on upkeep support.',
      criteriaChecks: [{ criterionId: criterion.id, checked: true }],
    });
    expect(afterSecond).toMatchObject({
      applicationStatus: 'APPROVED',
      approvals: 2,
      declines: 0,
      outcome: 'APPROVED',
    });

    // Student sees all 3 seats + rationales anonymized (member: null)
    const studentView = await approvalsService.quorum(
      { user: studentUser, permissions: ['application:read:self'] },
      app.id
    );
    expect(studentView.outcome).toBe('APPROVED');
    expect(studentView.seats).toHaveLength(3);
    expect(studentView.seats.every((s) => s.member === null)).toBe(true);
    expect(studentView.seats.filter((s) => s.status === 'APPROVE')).toHaveLength(2);

    // Student dashboard applications list includes 3-seat committee quorum decisions & rationales
    const studentList = await applicationsService.listMine(
      { user: studentUser, permissions: ['application:create', 'application:read:self'] },
      { page: 1, pageSize: 10 }
    );
    const listedApp = studentList.items.find((item) => item.id === app.id);
    expect(listedApp?.committeeQuorum).toBeTruthy();
    expect(listedApp.committeeQuorum).toMatchObject({ approvals: 2, declines: 0, outcome: 'APPROVED' });
    expect(listedApp.committeeQuorum.seats).toHaveLength(3);
    expect(listedApp.committeeQuorum.seats.filter((s) => s.status === 'APPROVE')).toHaveLength(2);

    // Admin overview includes full 3-seat breakdown and member names
    const overview = await administrationRepository.overview();
    const adminEntry = overview.committeeDecisions.find((d) => d.applicationId === app.id);
    expect(adminEntry).toBeTruthy();
    expect(adminEntry.quorum).toMatchObject({ approvals: 2, declines: 0, outcome: 'APPROVED' });
    expect(adminEntry.seats).toHaveLength(3);
    expect(adminEntry.seats.filter((s) => s.status === 'APPROVE')).toHaveLength(2);
    expect(adminEntry.seats.find((s) => s.seat === 'CHAIRPERSON')?.criteriaEvaluated).toHaveLength(1);
  }, 30_000);

  it('auto-rejects (DECLINED) once 2 independent committee members reject', async () => {
    const app = await prisma.assistanceApplication.create({
      data: {
        reference: `APP-QUORUM-NO-${run}`,
        studentId: student.id,
        semesterId: semester.id,
        type: 'TUITION',
        requestedAmount: 8000,
        reason: 'Tuition assistance request for 2-of-3 rejection verification.',
        status: 'SUBMITTED',
        outstandingBalanceSnapshot: 0,
        submittedAt: new Date(),
        version: 1,
      },
    });
    createdApps.push(app);

    const first = await approvalsService.castMemberVote(signerAuth(chairMembership.user), app.id, {
      decision: 'DECLINE',
      rationale: 'No pending fee balance shown in university ledger.',
    });
    expect(first).toMatchObject({ applicationStatus: 'AWAITING_APPROVALS', declines: 1, outcome: 'OPEN' });

    const second = await approvalsService.castMemberVote(signerAuth(treasurerMembership.user), app.id, {
      decision: 'DECLINE',
      rationale: 'Independently confirmed fees are cleared for this semester.',
    });
    expect(second).toMatchObject({ applicationStatus: 'DECLINED', declines: 2, outcome: 'DECLINED' });
  }, 30_000);

  it('only lists in-stock physical goods, blocks out-of-stock requests, and submits goods to the 2-of-3 committee review queue', async () => {
    const studentAuth = {
      user: studentUser,
      permissions: [PERMISSIONS.APPLICATION_CREATE, PERMISSIONS.APPLICATION_READ_SELF],
    };

    // Create a guaranteed out-of-stock item to confirm it never appears in catalog and cannot be requested
    const existingCat =
      (await prisma.inventoryCategory.findFirst()) ??
      (await (async () => {
        const createdCat = await prisma.inventoryCategory.create({
          data: { code: `TEST_CAT_${run}`, name: 'Test essentials' },
        });
        tempInventoryCategoryIds.push(createdCat.id);
        return createdCat;
      })());

    const outOfStockItem = await prisma.inventoryItem.create({
      data: {
        categoryId: existingCat.id,
        sku: `TEST-EMPTY-${run}`,
        name: `Out Of Stock Item ${run}`,
        normalizedName: `out of stock item ${run}`,
        unit: 'pack',
        active: true,
      },
    });
    tempInventoryItemIds.push(outOfStockItem.id);

    let catalog = await applicationsService.goodsCatalog(studentAuth);
    if (catalog.length === 0) {
      const loc =
        (await prisma.inventoryLocation.findFirst()) ??
        (await (async () => {
          const createdLoc = await prisma.inventoryLocation.create({
            data: { code: `TEST_LOC_${run}`, name: 'Test store' },
          });
          tempInventoryLocationIds.push(createdLoc.id);
          return createdLoc;
        })());
      const stockedItem = await prisma.inventoryItem.create({
        data: {
          categoryId: existingCat.id,
          sku: `TEST-GOOD-${run}`,
          name: 'Test Maize Flour',
          normalizedName: `test maize flour ${run}`,
          unit: 'packet',
          active: true,
        },
      });
      tempInventoryItemIds.push(stockedItem.id);
      const tempDonation = await prisma.physicalDonation.create({
        data: {
          clerkUserId: studentUser.id,
          donorName: 'Quorum Test Goods Donor',
          donorPhoneEncrypted: 'encrypted-placeholder',
          donorPhoneHash: `quorum-goods-${run}`,
          donorPhoneLast4: '0000',
          kind: 'GOODS',
          status: 'ACCEPTED',
          inspectedAt: new Date(),
          finalizedAt: new Date(),
        },
      });
      tempPhysicalDonationIds.push(tempDonation.id);
      const tempLine = await prisma.physicalDonationLine.create({
        data: {
          physicalDonationId: tempDonation.id,
          lineType: 'GOODS',
          itemName: 'Test Maize Flour',
          category: existingCat.code,
          quantity: 5,
          unit: 'packet',
          acceptedQuantity: 5,
          inspectionStatus: 'ACCEPTED',
        },
      });
      tempPhysicalDonationLineIds.push(tempLine.id);
      const batch = await prisma.inventoryBatch.create({
        data: {
          itemId: stockedItem.id,
          locationId: loc.id,
          sourcePhysicalDonationLineId: tempLine.id,
          batchNumber: `BATCH-${run}`,
          receivedQuantity: 5,
          availableQuantity: 5,
        },
      });
      tempInventoryBatchIds.push(batch.id);
      catalog = await applicationsService.goodsCatalog(studentAuth);
    }

    expect(catalog.every((item) => item.availableQuantity > 0)).toBe(true);
    expect(catalog.some((item) => item.id === outOfStockItem.id)).toBe(false);

    // Out-of-stock item must be rejected
    await expect(
      applicationsService.create(studentAuth, {
        type: 'GOODS',
        semesterCode: semester.code,
        requestedItems: [{ itemId: outOfStockItem.id, quantity: 1 }],
        reason: 'Trying to request an item that has zero units in store.',
      })
    ).rejects.toMatchObject({ statusCode: 422 });

    const picked = catalog[0];
    expect(picked).toBeTruthy();

    // Requesting more units than currently in store must be rejected
    if (picked.availableQuantity < 20) {
      await expect(
        applicationsService.create(studentAuth, {
          type: 'GOODS',
          semesterCode: semester.code,
          requestedItems: [{ itemId: picked.id, quantity: picked.availableQuantity + 1 }],
          reason: 'Trying to request more units than available in store.',
        })
      ).rejects.toMatchObject({ statusCode: 422 });
    }

    const created = await applicationsService.create(studentAuth, {
      type: 'GOODS',
      semesterCode: semester.code,
      requestedItems: [{ itemId: picked.id, quantity: 1 }],
      reason: 'Need physical food and hygiene essentials while awaiting semester funds.',
    });
    createdApps.push({ id: created.id });

    expect(created.type).toBe('GOODS');
    expect(created.requestedAmount).toBe('0');
    expect(created.requestedItems).toHaveLength(1);
    expect(created.requestedItems[0]).toMatchObject({
      itemId: picked.id,
      itemName: picked.name,
      unit: picked.unit,
      quantity: 1,
    });

    const submitted = await applicationsService.submit(studentAuth, created.id);
    expect(submitted.status).toBe('SUBMITTED');

    // Confirm it appears in the committee review queue alongside monetary applications
    const committeeQueue = await applicationsService.listAll(signerAuth(chairMembership.user), {
      page: 1,
      pageSize: 50,
    });
    expect(committeeQueue.items.some((entry) => entry.id === created.id && entry.type === 'GOODS')).toBe(true);

    const first = await approvalsService.castMemberVote(signerAuth(chairMembership.user), created.id, {
      decision: 'APPROVE',
      rationale: 'Student qualifies for physical goods support from store catalog.',
    });
    expect(first).toMatchObject({ applicationStatus: 'AWAITING_APPROVALS', approvals: 1, outcome: 'OPEN' });

    const second = await approvalsService.castMemberVote(signerAuth(treasurerMembership.user), created.id, {
      decision: 'APPROVE',
      rationale: 'Concur on physical goods assistance.',
    });
    expect(second).toMatchObject({ applicationStatus: 'APPROVED', approvals: 2, outcome: 'APPROVED' });

    const studentList = await applicationsService.listMine(studentAuth, { page: 1, pageSize: 10 });
    const goodsEntry = studentList.items.find((entry) => entry.id === created.id);
    expect(goodsEntry?.type).toBe('GOODS');
    expect(goodsEntry?.requestedItems?.[0]).toMatchObject({ itemId: picked.id, quantity: 1 });
    expect(goodsEntry?.committeeQuorum).toMatchObject({ approvals: 2, outcome: 'APPROVED' });

    const overview = await administrationRepository.overview();
    const adminGoodsEntry = overview.committeeDecisions.find((d) => d.applicationId === created.id);
    expect(adminGoodsEntry?.type).toBe('GOODS');
    expect(adminGoodsEntry?.requestedItems?.[0]).toMatchObject({ itemId: picked.id, quantity: 1 });
  }, 30_000);
});
