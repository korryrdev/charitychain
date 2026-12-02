'use strict';

import { z } from 'zod';
export const goodsCollectionQueueQuerySchema = z.object({ status: z.enum(['PENDING_CONFIRMATION','CONFIRMED','RELEASED','REJECTED','CANCELLED','EXPIRED']).default('CONFIRMED'), search: z.string().trim().max(100).optional(), page: z.coerce.number().int().positive().default(1), pageSize: z.coerce.number().int().positive().max(100).default(20) }).strict();
export const goodsCollectionParamsSchema = z.object({ collectionId: z.uuid() }).strict();
export const createGoodsCollectionSchema = z.object({ registrationNumber: z.string().trim().min(4).max(50), lines: z.array(z.object({ batchId: z.uuid(), quantity: z.coerce.number().int().positive() }).strict()).min(1).max(4) }).strict();
export const goodsConfirmationSchema = z.object({ token: z.string().min(20).max(200), decision: z.enum(['YES','NO']) }).strict();
