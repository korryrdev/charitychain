import { z } from 'zod';

export const africaTalkingInboundSchema = z.object({
  from: z.string().trim().min(3).max(32),
  text: z.string().trim().min(1).max(160),
  to: z.string().trim().max(32).optional(),
  id: z.string().trim().max(200).optional(),
  date: z.string().trim().max(80).optional(),
  networkCode: z.string().trim().max(32).optional(),
  linkId: z.string().trim().max(120).optional()
}).passthrough();
