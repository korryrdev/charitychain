import { randomBytes } from 'node:crypto';
import { prisma } from '@charitychain/database';

const recordInclude = {
  financialRecords: { include: { semester: true }, orderBy: { semester: { startsAt: 'asc' } } },
  payments: { include: { semester: true }, orderBy: { paidAt: 'desc' } },
  aidRecords: { include: { semester: true }, orderBy: { disbursedAt: 'desc' } },
  financeBlocks: { include: { semester: true }, orderBy: { blockedAt: 'desc' } },
  assistanceHistory: { include: { semester: true }, orderBy: { providedAt: 'desc' } },
};

export function createUniversityRecordsRepository(database = prisma) {
  return {
    findStudentById(id) {
      return database.student.findUnique({ where: { id }, include: recordInclude });
    },
    findStudentByUserId(userId) {
      return database.student.findUnique({ where: { userId }, include: recordInclude });
    },
    findSemester(code) {
      return code
        ? database.academicSemester.findUnique({ where: { code } })
        : database.academicSemester.findFirst({ where: { active: true }, orderBy: { startsAt: 'desc' } });
    },
    examCalendars(semesterId, programme) {
      return database.examCalendar.findMany({
        where: { semesterId, OR: [{ programme: null }, { programme }] },
        orderBy: { startsAt: 'asc' },
      });
    },
    async updateInstitutionalRecord(studentId, semesterId, input) {
      return database.$transaction(async (transaction) => {
        const profilePatch = {};
        if (input.feePayerType !== undefined) {
          profilePatch.feePayerType = input.feePayerType?.trim() ? input.feePayerType.trim() : null;
        }
        if (input.guardianName !== undefined) {
          profilePatch.guardianName = input.guardianName?.trim() ? input.guardianName.trim() : null;
        }
        if (input.guardianRelationship !== undefined) {
          profilePatch.guardianRelationship = input.guardianRelationship?.trim()
            ? input.guardianRelationship.trim()
            : null;
        }
        if (input.guardianSupportStatus !== undefined) {
          profilePatch.guardianSupportStatus = input.guardianSupportStatus?.trim()
            ? input.guardianSupportStatus.trim()
            : null;
        }
        if (input.welfareNotes !== undefined) {
          profilePatch.welfareNotes = input.welfareNotes?.trim() ? input.welfareNotes.trim() : null;
        }

        if (Object.keys(profilePatch).length > 0) {
          await transaction.student.update({
            where: { id: studentId },
            data: profilePatch,
          });
        }

        if (input.financialRecord && semesterId) {
          const { invoicedAmount, paidAmount, aidAmount = 0 } = input.financialRecord;
          const computedBalance = Math.max(0, invoicedAmount - paidAmount - aidAmount);
          const outstandingBalance =
            input.financialRecord.outstandingBalance !== undefined
              ? input.financialRecord.outstandingBalance
              : computedBalance;
          const status =
            input.financialRecord.status ??
            (outstandingBalance <= 0
              ? 'CLEARED'
              : paidAmount + aidAmount > 0
                ? 'PARTIALLY_PAID'
                : 'OVERDUE');

          const savedFinancial = await transaction.studentFinancialRecord.upsert({
            where: { studentId_semesterId: { studentId, semesterId } },
            update: {
              invoicedAmount,
              paidAmount,
              aidAmount,
              outstandingBalance,
              status,
              snapshotAt: new Date(),
            },
            create: {
              studentId,
              semesterId,
              invoicedAmount,
              paidAmount,
              aidAmount,
              outstandingBalance,
              status,
            },
          });

          // Keep open applications for this semester synced with the updated official balance snapshot.
          await transaction.assistanceApplication.updateMany({
            where: {
              studentId,
              semesterId,
              status: { in: ['DRAFT', 'SUBMITTED', 'MANUAL_REVIEW', 'VERIFIED', 'AWAITING_APPROVALS'] },
            },
            data: {
              financialRecordId: savedFinancial.id,
              outstandingBalanceSnapshot: outstandingBalance,
              financialSnapshotAt: new Date(),
            },
          });
        }

        if (input.payment && semesterId) {
          const reference = `UNI-PAY-${randomBytes(5).toString('hex').toUpperCase()}`;
          await transaction.studentPayment.create({
            data: {
              studentId,
              semesterId,
              reference,
              amount: input.payment.amount,
              source: input.payment.source,
              paidAt: input.payment.paidAt ?? new Date(),
              description: input.payment.description?.trim() || 'Recorded via institutional university registry',
            },
          });
        }

        return transaction.student.findUniqueOrThrow({ where: { id: studentId }, include: recordInclude });
      });
    },
  };
}

export const universityRecordsRepository = createUniversityRecordsRepository();
