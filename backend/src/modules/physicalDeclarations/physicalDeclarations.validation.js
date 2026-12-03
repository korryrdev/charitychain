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
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce.number().int().positive().max(50).default(20)
  })
  .strict();

// What the clerk actually counted. Name and phone are deliberately absent: they come from the
// donor's declaration, so the confirmation can only ever be sent to the donor's own number.
const { kind, lines } = createPhysicalDonationSchema.shape;
export const verifyDeclarationSchema = z
  .object({ kind, lines })
  .strict()
  .superRefine((value, context) => {
    const types = new Set(value.lines.map((item) => item.lineType));
    const matches =
      value.kind === 'MIXED' ? types.has('GOODS') && types.has('CASH') : types.size === 1 && types.has(value.kind);
    if (!matches) context.addIssue({ code: 'custom', path: ['lines'], message: 'Line types must match the donation kind.' });
  });
