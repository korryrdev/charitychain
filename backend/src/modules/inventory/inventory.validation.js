import { z } from 'zod';
export const inventoryIdParamsSchema = z.object({ batchId: z.uuid() }).strict();
export const donationInventoryParamsSchema = z.object({ donationId: z.uuid() }).strict();
export const inventoryCategoryParamsSchema = z.object({ categoryId: z.uuid() }).strict();
export const inventoryItemParamsSchema = z.object({ itemId: z.uuid() }).strict();
export const createCategorySchema = z.object({ code: z.string().trim().regex(/^[A-Z0-9_]{2,40}$/), name: z.string().trim().min(2).max(100), description: z.string().trim().max(500).optional() }).strict();
export const updateCategorySchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    active: z.boolean().optional()
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one category field to update.');
export const createInventoryItemSchema = z
  .object({
    categoryId: z.uuid(),
    name: z.string().trim().min(2).max(120),
    unit: z.string().trim().min(1).max(40),
    sku: z.string().trim().regex(/^[A-Z0-9_-]{2,60}$/).optional(),
    active: z.boolean().optional()
  })
  .strict();
export const updateInventoryItemSchema = z
  .object({
    categoryId: z.uuid().optional(),
    name: z.string().trim().min(2).max(120).optional(),
    unit: z.string().trim().min(1).max(40).optional(),
    active: z.boolean().optional()
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one item field to update.');
export const createLocationSchema = z.object({ code: z.string().trim().regex(/^[A-Z0-9_-]{2,40}$/), name: z.string().trim().min(2).max(100) }).strict();
export const receiveDonationSchema = z.object({ locationId: z.uuid(), lines: z.array(z.object({ lineId: z.uuid(), batchNumber: z.string().trim().min(4).max(80), expiresAt: z.coerce.date().optional() }).strict()).min(1) }).strict();
const flag = z.enum(['true', 'false']).transform((value) => value === 'true');
export const inventoryListQuerySchema = z.object({ categoryId: z.uuid().optional(), locationId: z.uuid().optional(), status: z.enum(['AVAILABLE','RESERVED','DEPLETED','EXPIRED','QUARANTINED','DISPOSED']).optional(), search: z.string().trim().max(100).optional(), expiring: flag.optional(), lowStock: flag.optional(), page: z.coerce.number().int().positive().default(1), pageSize: z.coerce.number().int().positive().max(100).default(25) }).strict();
export const adjustmentSchema = z.object({ quantity: z.coerce.number().int().refine((value) => value !== 0), reason: z.string().trim().min(5).max(500), referenceId: z.string().trim().min(4).max(120) }).strict();
export const reservationSchema = z.object({ batchId: z.uuid(), targetType: z.string().trim().min(2).max(50), targetId: z.string().trim().min(2).max(100), quantity: z.coerce.number().int().positive(), expiresAt: z.coerce.date().refine((date) => date > new Date(), 'Expiry must be in the future.') }).strict();
export const reservationIdParamsSchema = z.object({ reservationId: z.uuid() }).strict();
export const stockCountSchema = z.object({ locationId: z.uuid(), notes: z.string().trim().max(500).optional(), lines: z.array(z.object({ batchId: z.uuid(), countedQuantity: z.coerce.number().int().nonnegative(), reason: z.string().trim().max(500).optional() }).strict()).min(1) }).strict();
