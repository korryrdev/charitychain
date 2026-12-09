import { prisma } from '@charitychain/database';
import { AppError } from '../../errors/AppError.js';
import { ConflictError } from '../../errors/ConflictError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import {
  assertCanEvaluateChecklist,
  assertCanManageEligibilityCriteria,
  assertCanReadVettingPolicies,
} from './vetting.policy.js';

function notFound(message) {
  return new AppError({ message, code: ERROR_CODES.RESOURCE_NOT_FOUND, statusCode: 404 });
}

const TERMINAL_APPLICATION_STATUSES = new Set([
  'APPROVED',
  'DISBURSEMENT_PENDING',
  'FUNDED',
  'DECLINED',
  'REJECTED',
  'CANCELLED',
]);

function summarizeChecklist(items) {
  const activeItems = items.filter((item) => item.active);
  const total = activeItems.length;
  const checkedCount = activeItems.filter((item) => item.checked).length;
  const mandatoryItems = activeItems.filter((item) => item.required);
  const mandatoryTotal = mandatoryItems.length;
  const mandatoryChecked = mandatoryItems.filter((item) => item.checked).length;
  return {
    total,
    checkedCount,
    mandatoryTotal,
    mandatoryChecked,
    allMandatoryMet: mandatoryTotal === 0 || mandatoryChecked === mandatoryTotal,
  };
}

export function createEligibilityCriteriaService(database = prisma) {
  return {
    async listCriteria(auth, { activeOnly = false } = {}) {
      assertCanReadVettingPolicies(auth);
      return database.eligibilityCriterion.findMany({
        where: activeOnly ? { active: true } : undefined,
        orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
        include: { _count: { select: { checks: true } } },
      });
    },

    async createCriterion(auth, input) {
      assertCanManageEligibilityCriteria(auth);
      const count = await database.eligibilityCriterion.count();
      const title = input.title.trim();
      const existingSameTitle = await database.eligibilityCriterion.findFirst({
        where: { title: { equals: title, mode: 'insensitive' } },
        select: { id: true },
      });
      if (existingSameTitle) {
        throw new ConflictError('An eligibility criterion with that title already exists.');
      }
      return database.eligibilityCriterion.create({
        data: {
          title,
          category: input.category?.trim() ? input.category.trim() : 'General',
          threshold: input.threshold?.trim() ? input.threshold.trim() : null,
          description: input.description?.trim() ? input.description.trim() : null,
          required: input.required ?? true,
          active: input.active ?? true,
          displayOrder: input.displayOrder ?? count,
          createdByUserId: auth.user.id ?? null,
        },
        include: { _count: { select: { checks: true } } },
      });
    },

    async updateCriterion(auth, criterionId, input) {
      assertCanManageEligibilityCriteria(auth);
      const existing = await database.eligibilityCriterion.findUnique({ where: { id: criterionId } });
      if (!existing) throw notFound('Eligibility criterion not found.');
      if (input.title !== undefined) {
        const trimmed = input.title.trim();
        const duplicate = await database.eligibilityCriterion.findFirst({
          where: {
            id: { not: criterionId },
            title: { equals: trimmed, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (duplicate) {
          throw new ConflictError('Another eligibility criterion already uses that title.');
        }
      }
      const data = {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.category !== undefined ? { category: input.category.trim() } : {}),
        ...(input.threshold !== undefined
          ? { threshold: input.threshold === null || input.threshold.trim() === '' ? null : input.threshold.trim() }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description === null || input.description.trim() === '' ? null : input.description.trim() }
          : {}),
        ...(input.required !== undefined ? { required: input.required } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
      };
      return database.eligibilityCriterion.update({
        where: { id: criterionId },
        data,
        include: { _count: { select: { checks: true } } },
      });
    },

    async deleteCriterion(auth, criterionId) {
      assertCanManageEligibilityCriteria(auth);
      const existing = await database.eligibilityCriterion.findUnique({
        where: { id: criterionId },
        include: { _count: { select: { checks: true } } },
      });
      if (!existing) throw notFound('Eligibility criterion not found.');
      if ((existing._count?.checks ?? 0) > 0) {
        throw new ConflictError(
          'This criterion has recorded committee evaluations and cannot be deleted. Pause it instead so audit history stays intact.'
        );
      }
      try {
        await database.eligibilityCriterion.delete({ where: { id: criterionId } });
        return { id: existing.id, deleted: true };
      } catch (error) {
        if (error?.code === 'P2003') {
          throw new ConflictError(
            'This criterion has recorded committee evaluations and cannot be deleted. Pause it instead so audit history stays intact.'
          );
        }
        throw error;
      }
    },

    async getApplicationChecklist(auth, applicationId) {
      const application = await database.assistanceApplication.findUnique({
        where: { id: applicationId },
        select: { id: true, status: true, student: { select: { userId: true } } },
      });
      if (!application) throw notFound('Assistance application not found.');
      const isOwningStudent = Boolean(auth?.user?.id && application.student?.userId === auth.user.id);
      if (!isOwningStudent) {
        assertCanReadVettingPolicies(auth);
      }

      const [activeCriteria, savedChecks] = await Promise.all([
        database.eligibilityCriterion.findMany({
          where: { active: true },
          orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
        }),
        database.applicationEligibilityCheck.findMany({
          where: { applicationId },
          include: {
            criterion: true,
            checkedBy: { select: { id: true, name: true, email: true } },
          },
        }),
      ]);

      const checkByCriterionId = new Map(savedChecks.map((check) => [check.criterionId, check]));
      const seen = new Set();
      const items = [];

      for (const criterion of activeCriteria) {
        seen.add(criterion.id);
        const saved = checkByCriterionId.get(criterion.id);
        items.push({
          criterionId: criterion.id,
          title: criterion.title,
          category: criterion.category,
          threshold: criterion.threshold,
          description: criterion.description,
          required: criterion.required,
          active: criterion.active,
          displayOrder: criterion.displayOrder,
          checked: Boolean(saved?.checked),
          notes: saved?.notes ?? null,
          checkedAt: saved?.checkedAt ? saved.checkedAt.toISOString() : null,
          checkedBy: saved?.checkedBy ? { id: saved.checkedBy.id, name: saved.checkedBy.name } : null,
        });
      }

      // Preserve any previously evaluated criteria that were later paused by an admin.
      for (const saved of savedChecks) {
        if (seen.has(saved.criterionId) || !saved.criterion) continue;
        items.push({
          criterionId: saved.criterion.id,
          title: saved.criterion.title,
          category: saved.criterion.category,
          threshold: saved.criterion.threshold,
          description: saved.criterion.description,
          required: saved.criterion.required,
          active: saved.criterion.active,
          displayOrder: saved.criterion.displayOrder,
          checked: Boolean(saved.checked),
          notes: saved.notes ?? null,
          checkedAt: saved.checkedAt ? saved.checkedAt.toISOString() : null,
          checkedBy: saved.checkedBy ? { id: saved.checkedBy.id, name: saved.checkedBy.name } : null,
        });
      }

      return {
        applicationId: application.id,
        locked: TERMINAL_APPLICATION_STATUSES.has(application.status),
        items,
        summary: summarizeChecklist(items),
      };
    },

    async saveApplicationChecklist(auth, applicationId, checks) {
      assertCanEvaluateChecklist(auth);
      const application = await database.assistanceApplication.findUnique({
        where: { id: applicationId },
        select: { id: true, status: true },
      });
      if (!application) throw notFound('Assistance application not found.');
      if (TERMINAL_APPLICATION_STATUSES.has(application.status)) {
        throw new ConflictError('Eligibility checklist cannot be modified after a final decision has been recorded.');
      }

      const criterionIds = [...new Set(checks.map((entry) => entry.criterionId))];
      const validCriteria = await database.eligibilityCriterion.findMany({
        where: { id: { in: criterionIds } },
        select: { id: true },
      });
      if (validCriteria.length !== criterionIds.length) {
        throw new AppError({
          message: 'One or more eligibility criteria do not exist.',
          code: ERROR_CODES.VALIDATION_FAILED,
          statusCode: 422,
        });
      }

      const now = new Date();
      await database.$transaction(
        checks.map((entry) =>
          database.applicationEligibilityCheck.upsert({
            where: {
              applicationId_criterionId: {
                applicationId,
                criterionId: entry.criterionId,
              },
            },
            update: {
              checked: entry.checked,
              notes: entry.notes?.trim() ? entry.notes.trim() : null,
              checkedByUserId: auth.user.id ?? null,
              checkedAt: entry.checked ? now : null,
            },
            create: {
              applicationId,
              criterionId: entry.criterionId,
              checked: entry.checked,
              notes: entry.notes?.trim() ? entry.notes.trim() : null,
              checkedByUserId: auth.user.id ?? null,
              checkedAt: entry.checked ? now : null,
            },
          })
        )
      );

      return this.getApplicationChecklist(auth, applicationId);
    },

    async getApplicationStudentEvidence(auth, applicationId) {
      assertCanReadVettingPolicies(auth);
      const application = await database.assistanceApplication.findUnique({
        where: { id: applicationId },
        include: {
          semester: true,
          financialRecord: { include: { semester: true } },
          student: {
            include: {
              financialRecords: {
                include: { semester: true },
                orderBy: { semester: { startsAt: 'desc' } },
              },
              payments: {
                include: { semester: true },
                orderBy: { paidAt: 'desc' },
              },
              aidRecords: {
                include: { semester: true },
                orderBy: { disbursedAt: 'desc' },
              },
              financeBlocks: {
                include: { semester: true },
                orderBy: { blockedAt: 'desc' },
              },
              assistanceHistory: {
                include: { semester: true },
                orderBy: { providedAt: 'desc' },
              },
              applications: {
                orderBy: { createdAt: 'desc' },
                include: {
                  semester: { select: { code: true, name: true } },
                  disbursement: { select: { status: true, amount: true, completedAt: true } },
                },
              },
              goodsCollections: {
                orderBy: { createdAt: 'desc' },
                include: {
                  semester: { select: { code: true, name: true } },
                  lines: { select: { itemName: true, quantity: true, unit: true } },
                },
              },
            },
          },
        },
      });
      if (!application) throw notFound('Assistance application not found.');

      const student = application.student;
      const toNum = (val) => (val === null || val === undefined ? 0 : Number(val));
      const toIso = (val) => (val instanceof Date ? val.toISOString() : val ? String(val) : null);

      const financialRecords = student.financialRecords.map((rec) => ({
        id: rec.id,
        semesterCode: rec.semester.code,
        semesterName: rec.semester.name,
        academicYear: rec.semester.academicYear,
        invoicedAmount: toNum(rec.invoicedAmount),
        paidAmount: toNum(rec.paidAmount),
        aidAmount: toNum(rec.aidAmount),
        outstandingBalance: toNum(rec.outstandingBalance),
        currency: rec.currency,
        status: rec.status,
        snapshotAt: toIso(rec.snapshotAt),
      }));

      const currentFinancial =
        financialRecords.find((rec) => rec.semesterCode === application.semester.code) ??
        financialRecords[0] ??
        null;

      const payments = student.payments.map((payment) => ({
        id: payment.id,
        semesterCode: payment.semester.code,
        reference: payment.reference,
        amount: toNum(payment.amount),
        source: payment.source,
        paidAt: toIso(payment.paidAt),
        description: payment.description ?? null,
      }));

      const totalsBySource = {
        FAMILY: 0,
        SELF: 0,
        HELB: 0,
        SCHOLARSHIP: 0,
        NGO: 0,
        UNIVERSITY_WAIVER: 0,
      };
      for (const payment of payments) {
        if (payment.source in totalsBySource) {
          totalsBySource[payment.source] += payment.amount;
        }
      }

      const aidRecords = student.aidRecords.map((aid) => ({
        id: aid.id,
        semesterCode: aid.semester.code,
        aidType: aid.aidType,
        providerName: aid.providerName,
        awardedAmount: toNum(aid.awardedAmount),
        disbursedAmount: toNum(aid.disbursedAmount),
        status: aid.status,
        disbursedAt: toIso(aid.disbursedAt),
      }));

      const financeBlocks = student.financeBlocks.map((block) => ({
        id: block.id,
        semesterCode: block.semester.code,
        blockType: block.blockType,
        reason: block.reason,
        blockedAt: toIso(block.blockedAt),
        resolvedAt: toIso(block.resolvedAt),
      }));

      return {
        application: {
          id: application.id,
          reference: application.reference,
          type: application.type,
          requestedAmount: toNum(application.requestedAmount),
          requestedItems: Array.isArray(application.requestedItems) ? application.requestedItems : [],
          currency: application.currency,
          reason: application.reason,
          status: application.status,
          outstandingBalanceSnapshot: toNum(application.outstandingBalanceSnapshot),
          submittedAt: toIso(application.submittedAt),
          semester: {
            code: application.semester.code,
            name: application.semester.name,
            academicYear: application.semester.academicYear,
            feeDueAt: toIso(application.semester.feeDueAt),
          },
        },
        student: {
          id: student.id,
          registrationNumber: student.registrationNumber,
          institutionalEmail: student.institutionalEmail ?? null,
          fullName: student.fullName,
          programme: student.programme,
          school: student.school,
          yearOfStudy: student.yearOfStudy,
          academicStatus: student.academicStatus,
          admittedAt: toIso(student.admittedAt),
          expectedGraduation: toIso(student.expectedGraduation),
          linked: Boolean(student.userId),
          feePayerType: student.feePayerType ?? null,
          guardianName: student.guardianName ?? null,
          guardianRelationship: student.guardianRelationship ?? null,
          guardianSupportStatus: student.guardianSupportStatus ?? null,
          welfareNotes: student.welfareNotes ?? null,
        },
        fees: {
          currentSemesterRecord: currentFinancial,
          records: financialRecords,
          activeBlocks: financeBlocks.filter((block) => !block.resolvedAt),
          allBlocks: financeBlocks,
        },
        guardianAndPayments: {
          feePayerType: student.feePayerType ?? null,
          guardianName: student.guardianName ?? null,
          guardianRelationship: student.guardianRelationship ?? null,
          guardianSupportStatus: student.guardianSupportStatus ?? null,
          totalsBySource,
          totalPaymentsAmount: payments.reduce((sum, p) => sum + p.amount, 0),
          paymentCount: payments.length,
          payments,
          aidRecords,
          totalAidDisbursed: aidRecords.reduce((sum, a) => sum + a.disbursedAmount, 0),
        },
        welfareAndHistory: {
          welfareNotes: student.welfareNotes ?? null,
          priorApplications: student.applications.map((item) => ({
            id: item.id,
            reference: item.reference,
            type: item.type,
            semesterCode: item.semester.code,
            requestedAmount: toNum(item.requestedAmount),
            requestedItems: Array.isArray(item.requestedItems) ? item.requestedItems : [],
            status: item.status,
            disbursementStatus: item.disbursement?.status ?? null,
            disbursementAmount: item.disbursement ? toNum(item.disbursement.amount) : null,
            createdAt: toIso(item.createdAt),
          })),
          goodsCollections: student.goodsCollections.map((col) => ({
            id: col.id,
            reference: col.reference,
            semesterCode: col.semester.code,
            status: col.status,
            releasedAt: toIso(col.releasedAt),
            itemsSummary: col.lines.map((line) => `${line.quantity} ${line.unit} ${line.itemName}`).join(', '),
          })),
          externalAssistanceHistory: student.assistanceHistory.map((entry) => ({
            id: entry.id,
            semesterCode: entry.semester.code,
            assistanceType: entry.assistanceType,
            providerName: entry.providerName,
            amount: toNum(entry.amount),
            providedAt: toIso(entry.providedAt),
          })),
        },
      };
    },
  };
}

export const eligibilityCriteriaService = createEligibilityCriteriaService();
