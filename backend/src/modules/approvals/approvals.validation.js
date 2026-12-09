'use strict';

import { z } from 'zod';

export const approvalApplicationParamsSchema = z.object({ applicationId: z.uuid() }).strict();
export const approvalRoundParamsSchema = z.object({ roundId: z.uuid() }).strict();
export const openApprovalSchema = z.object({ reason: z.string().trim().min(10).max(500) }).strict();
export const decisionSchema = z
  .object({ decision: z.enum(['APPROVE', 'DECLINE']), rationale: z.string().trim().min(15).max(1000) })
  .strict();

export const memberVoteSchema = z
  .object({
    decision: z.enum(['APPROVE', 'DECLINE']),
    rationale: z.string().trim().min(5, 'Enter a decision rationale (at least 5 characters).').max(1000),
    criteriaChecks: z
      .array(
        z.object({
          criterionId: z.uuid(),
          checked: z.boolean(),
          notes: z.string().trim().max(500).nullable().optional(),
        })
      )
      .max(100)
      .optional(),
  })
  .strict();
