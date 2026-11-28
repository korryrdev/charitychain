import { describe, expect, it, vi } from 'vitest';
import { createPaymentsService } from '../../src/modules/payments/payments.service.js';
import { createPaymentStatusJob } from '../../src/jobs/paymentStatus.job.js';

describe('paymentsService.reconcilePendingStk & paymentStatusJob', () => {
  it('settles open STK attempts from Daraja query and expires stale unanswered attempts after 5 minutes', async () => {
    const now = new Date('2026-11-28T13:05:00Z');
    const freshCreated = new Date('2026-11-28T13:04:00Z');
    const staleCreated = new Date('2026-11-28T12:58:00Z');

    const freshAttempt = {
      id: 'att-fresh',
      donationId: 'don-fresh',
      provider: 'MPESA',
      flow: 'STK_PUSH',
      status: 'PENDING',
      amount: { toNumber: () => 500, equals: () => true },
      currency: 'KES',
      providerRequestId: 'ws_CO_fresh',
      submittedAt: freshCreated,
      createdAt: freshCreated,
      donation: { id: 'don-fresh', status: 'PAYMENT_REQUESTED' }
    };

    const staleAttempt = {
      id: 'att-stale',
      donationId: 'don-stale',
      provider: 'MPESA',
      flow: 'STK_PUSH',
      status: 'PENDING',
      amount: { toNumber: () => 1000, equals: () => true },
      currency: 'KES',
      providerRequestId: 'ws_CO_stale',
      submittedAt: staleCreated,
      createdAt: staleCreated,
      donation: { id: 'don-stale', status: 'PAYMENT_REQUESTED' }
    };

    const repository = {
      listPendingStkAttempts: vi.fn().mockResolvedValue([freshAttempt, staleAttempt]),
      findProviderEvent: vi.fn().mockResolvedValue(null),
      findAttemptByProviderRequest: vi
        .fn()
        .mockImplementation(async (reqId) => (reqId === 'ws_CO_fresh' ? freshAttempt : staleAttempt)),
      createProviderEvent: vi.fn().mockResolvedValue({ id: 'evt-1' }),
      transitionAttempt: vi.fn().mockResolvedValue({}),
      completeProviderEvent: vi.fn().mockResolvedValue({}),
      rejectProviderEvent: vi.fn().mockResolvedValue({})
    };

    const donations = {
      fail: vi.fn().mockResolvedValue({}),
      confirm: vi.fn(),
      reconcile: vi.fn(),
      markProviderPending: vi.fn()
    };

    const stkQuery = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ resultCode: '1032', resultMessage: 'Cancelled by user' })
        .mockResolvedValueOnce({ resultCode: null, resultMessage: 'Still under processing' })
    };

    const service = createPaymentsService({
      repository,
      donations,
      stkQuery,
      secretFor: () => 'test-secret'
    });

    const summary = await service.reconcilePendingStk({
      now: () => now,
      staleAfterMs: 5 * 60_000,
      minAgeMs: 20_000
    });

    expect(summary).toEqual({ checked: 2, settled: 1, expired: 1, errors: 0 });
    expect(donations.fail).toHaveBeenCalledWith('don-fresh', '1032', 'Cancelled by user');
    expect(donations.fail).toHaveBeenCalledWith(
      'don-stale',
      '1037',
      'M-Pesa STK prompt timed out before provider confirmation was received.'
    );
  });

  it('wires paymentStatusJob with the scheduled interval', async () => {
    const refresh = vi.fn().mockResolvedValue({ checked: 0 });
    const job = createPaymentStatusJob({ refresh, intervalMs: 60_000 });
    expect(job.name).toBe('payment-status');
    expect(job.intervalMs).toBe(60_000);
    await expect(job.run()).resolves.toEqual({ checked: 0 });
    expect(refresh).toHaveBeenCalledOnce();
  });
});
