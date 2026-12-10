import { z } from 'zod';
import { createPhysicalDonationSchema } from '../physicalDonations/physicalDonations.validation.js';

// A donor only says *which* catalog item and how many. Names and units come from the catalog on
// the server, so a declaration can never carry made-up items or free text onto the clerk's screen.
const declaredLine = z
  .object({
    lineType: z.enum(['GOODS', 'CASH']),
    itemId: z.uuid().optional(),
    quantity: z.coerce.number().int().positive().max(100000),
    declaredValue: z.coerce.number().positive().max(100000000).optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.lineType === 'GOODS' && !value.itemId) {
      context.addIssue({ code: 'custom', path: ['itemId'], message: 'Choose an item from the goods list.' });
    }
    if (value.lineType === 'CASH' && value.declaredValue === undefined) {
      context.addIssue({ code: 'custom', path: ['declaredValue'], message: 'Cash lines require an amount.' });
    }
  });

export const createDeclarationSchema = z
  .object({
    donorName: z.string().trim().min(2).max(120),
    donorPhone: z.string().regex(/^254[17]\d{8}$/),
    lines: z.array(declaredLine).min(1).max(50)
  })
  .strict();

export const declarationIdParamsSchema = z.object({ declarationId: z.uuid() }).strict();

export const declarationListQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    status: z.enum(['OPEN', 'VERIFIED', 'REJECTED', 'CANCELLED', 'ALL']).default('OPEN'),
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce.number().int().positive().max(50).default(20)
  })
  .strict();

// Verification is strictly read-only against the donor's declaration: an empty body confirms
// the exact declared lines on the server. If legacy callers supply kind/lines, they are validated
// for shape and must exactly match the donor's declared items and counts.
const { kind, lines } = createPhysicalDonationSchema.shape;
export const verifyDeclarationSchema = z
  .object({
    kind: kind.optional(),
    lines: lines.optional()
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.kind && !value.lines) || (!value.kind && value.lines)) {
      context.addIssue({
        code: 'custom',
        path: ['lines'],
        message: 'Provide both kind and lines, or omit both to confirm the donor declaration as-is.'
      });
    }
  });

export const rejectDeclarationSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, 'Provide a clear reason (at least 5 characters) explaining what did not match.')
      .max(500)
  })
  .strict();
