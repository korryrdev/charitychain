import { z } from 'zod';

export const universityStudentParamsSchema = z.object({ studentId: z.uuid() }).strict();
export const semesterQuerySchema = z.object({ semesterCode: z.string().trim().max(30).optional() }).strict();

export const updateInstitutionalRecordSchema = z
  .object({
    feePayerType: z.string().trim().max(60).nullable().optional(),
    guardianName: z.string().trim().max(120).nullable().optional(),
    guardianRelationship: z.string().trim().max(60).nullable().optional(),
    guardianSupportStatus: z.string().trim().max(160).nullable().optional(),
    welfareNotes: z.string().trim().max(600).nullable().optional(),
    financialRecord: z
      .object({
        semesterCode: z.string().trim().max(30).optional(),
        invoicedAmount: z.coerce.number().nonnegative(),
        paidAmount: z.coerce.number().nonnegative(),
        aidAmount: z.coerce.number().nonnegative().default(0),
        outstandingBalance: z.coerce.number().nonnegative().optional(),
        status: z.enum(['CLEARED', 'PARTIALLY_PAID', 'OVERDUE', 'BLOCKED']).optional(),
      })
      .strict()
      .optional(),
    payment: z
      .object({
        semesterCode: z.string().trim().max(30).optional(),
        amount: z.coerce.number().positive(),
        source: z.enum(['FAMILY', 'SELF', 'HELB', 'SCHOLARSHIP', 'NGO', 'UNIVERSITY_WAIVER']),
        description: z.string().trim().max(240).optional(),
        paidAt: z.coerce.date().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
