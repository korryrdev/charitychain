import { createScheduledJob } from './jobFactory.js';
import { paymentsService } from '../modules/payments/payments.service.js';

export const createPaymentStatusJob = ({
  refresh = () => paymentsService.reconcilePendingStk(),
  intervalMs = 60_000
} = {}) =>
  createScheduledJob({
    name: 'payment-status',
    intervalMs,
    execute: () => refresh()
  });
