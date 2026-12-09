import { z } from 'zod';

const requestedGoodsItemSchema = z
  .object({
    itemId: z.uuid(),
    quantity: z.coerce.number().int().min(1).max(20),
  })
  .strict();

export const createApplicationSchema = z
  .object({
    type: z.enum(['TUITION', 'UPKEEP', 'GOODS']),
    requestedAmount: z.coerce.number().min(0).max(1000000).optional(),
    requestedItems: z.array(requestedGoodsItemSchema).min(1).max(15).optional(),
    reason: z.string().trim().min(20).max(2000),
    semesterCode: z.string().trim().min(5).max(30).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.type === 'GOODS') {
      if (!data.requestedItems || data.requestedItems.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['requestedItems'],
          message: 'Select at least one physical item and quantity.',
        });
      }
    } else if (!Number.isFinite(data.requestedAmount) || Number(data.requestedAmount) <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['requestedAmount'],
        message: 'Enter a requested amount above zero.',
      });
    }
  });

export const updateDraftSchema = z
  .object({
    requestedAmount: z.coerce.number().min(0).max(1000000).optional(),
    requestedItems: z.array(requestedGoodsItemSchema).min(1).max(15).optional(),
    reason: z.string().trim().min(20).max(2000),
    version: z.coerce.number().int().positive(),
  })
  .strict();

export const applicationIdParamsSchema = z.object({ applicationId: z.uuid() }).strict();

export const applicationListQuerySchema = z
  .object({
    status: z
      .enum([
        'DRAFT',
        'SUBMITTED',
        'VETTING',
        'VERIFIED',
        'MANUAL_REVIEW',
        'REJECTED',
        'AWAITING_APPROVALS',
        'APPROVED',
        'DECLINED',
        'DISBURSEMENT_PENDING',
        'FUNDED',
        'CANCELLED',
      ])
      .optional(),
    type: z.enum(['TUITION', 'UPKEEP', 'GOODS']).optional(),
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce.number().int().positive().max(100).default(25),
  })
  .strict();

export const transitionApplicationSchema = z
  .object({
    status: z.enum([
      'VETTING',
      'VERIFIED',
      'MANUAL_REVIEW',
      'REJECTED',
      'AWAITING_APPROVALS',
      'APPROVED',
      'DECLINED',
      'DISBURSEMENT_PENDING',
      'FUNDED',
    ]),
    reason: z.string().trim().min(5).max(1000),
    version: z.coerce.number().int().positive(),
  })
  .strict();
