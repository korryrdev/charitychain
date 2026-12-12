'use strict';

import { z } from 'zod';
import { FEEDBACK_GROUP_CODES } from './feedback.roles.js';

const groupEnum = z.enum(FEEDBACK_GROUP_CODES);

export const listFeedbackQuerySchema = z.object({
  box: z.enum(['all', 'inbox', 'sent']).default('all'),
  unreadOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25)
});

export const createFeedbackSchema = z.object({
  recipientRoleGroup: groupEnum,
  recipientUserId: z.string().uuid().optional().nullable(),
  subject: z.string().trim().min(3, 'Enter a short subject (at least 3 characters).').max(160),
  body: z.string().trim().min(5, 'Write a clear feedback message (at least 5 characters).').max(4000),
  pagePath: z.string().trim().max(240).optional().nullable()
});

export const replyFeedbackSchema = z.object({
  body: z.string().trim().min(2, 'Enter a reply message (at least 2 characters).').max(4000)
});

export const threadIdParamSchema = z.object({
  threadId: z.string().uuid()
});
