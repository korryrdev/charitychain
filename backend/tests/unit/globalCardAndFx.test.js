import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { createFxFeedService } from '../../src/integrations/chainlink/fxFeed.service.js';
import { createPaystackBankAdapter } from '../../src/integrations/bank/paystackBank.adapter.js';
import { createBankProvider } from '../../src/integrations/bank/bankProviderFactory.js';
import { createPaymentsService } from '../../src/modules/payments/payments.service.js';
import { createPaymentProviderFactory } from '../../src/modules/payments/paymentProviderFactory.js';
import { createMoneyDonationsService } from '../../src/modules/moneyDonations/moneyDonations.service.js';
import { createStablecoinService } from '../../src/modules/crypto/stablecoin.service.js';

describe('Priority 1: Global multi-currency donations, Paystack, and Chainlink FX', () => {
  it('queries live ChainlinkFxAndAutomation rates when enabled and falls back cleanly when offline', async () => {
    const mockContract = {
      methods: {
        latestUsdKesRate: vi.fn(() => ({
          call: vi.fn().mockResolvedValue({
            rateScaled: '13245000000',
            decimals: '8',
            usingFallback: false
          })
        }))
      }
    };

    const liveFx = createFxFeedService({
      blockchainConfig: {
        enabled: true,
        rpcUrl: 'http://127.0.0.1:8545',
        contracts: { chainlinkFx: '0x7777777777777777777777777777777777777777' }
      },
      web3Factory: () => ({}),
      contractFactory: () => mockContract
    });

    const usdQuote = await liveFx.quoteCurrency({ amount: 50, currency: 'USD' });
    expect(usdQuote).toMatchObject({
      currency: 'USD',
      amount: 50,
      kesPerUnit: 132.45,
      kesAmount: 6622.5,
      kesAmountMinor: '662250',
      source: 'CHAINLINK_FEED'
    });

    const table = await liveFx.listQuotes();
    expect(table.rates.KES).toBe(1);
    expect(table.rates.USD).toBe(132.45);
    expect(table.rates.EUR).toBeGreaterThan(132.45);

    const offlineFx = createFxFeedService({
      blockchainConfig: { enabled: false, rpcUrl: null, contracts: {} }
    });
    const fallbackQuote = await offlineFx.quoteCurrency({ amount: 10, currency: 'USD' });
    expect(fallbackQuote).toMatchObject({
      kesPerUnit: 129.5,
      kesAmount: 1295,
      source: 'OFFLINE_FALLBACK'
    });
  });

  it('initializes Paystack international card checkout in KES with Chainlink FX metadata and verifies webhooks', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: true,
          data: {
            authorization_url: 'https://checkout.paystack.com/test-session-123',
            reference: 'MAL-GLOBAL-1'
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: true,
          data: {
            id: 987654321,
            reference: 'MAL-GLOBAL-1',
            status: 'success',
            amount: 1295000,
            gateway_response: 'Approved'
          }
        })
      });

    const fxFeed = createFxFeedService({
      blockchainConfig: { enabled: false, rpcUrl: null, contracts: {} }
    });
    const adapter = createPaystackBankAdapter({
      apiKey: 'sk_test_charitychain_secret',
      fxFeed,
      fetchImpl: fetchMock
    });

    const init = await adapter.initiate({
      attempt: { id: 'att-1' },
      donation: {
        id: 'don-1',
        trackingId: 'MAL-GLOBAL-1',
        amount: { toString: () => '100' },
        currency: 'USD',
        donorProfile: { user: { email: 'alice@global.example' } }
      },
      returnUrl: 'http://localhost:5173/donor/donate'
    });

    expect(init).toMatchObject({
      providerRequestId: 'MAL-GLOBAL-1',
      status: 'PENDING',
      checkoutUrl: 'https://checkout.paystack.com/test-session-123',
      checkoutMode: 'PAYSTACK_HOSTED',
      fxQuote: { currency: 'USD', kesAmount: 12950 }
    });

    const initBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(initBody).toMatchObject({
      email: 'alice@global.example',
      amount: 1295000,
      currency: 'KES',
      reference: 'MAL-GLOBAL-1',
      callback_url: 'http://localhost:5173/donor/donate'
    });

    const verify = await adapter.reconcile({ reference: 'MAL-GLOBAL-1' });
    expect(verify).toMatchObject({
      status: 'SUCCEEDED',
      providerTransactionId: '987654321',
      resultCode: 'SUCCESS'
    });

    const rawBody = JSON.stringify({ event: 'charge.success', data: { reference: 'MAL-GLOBAL-1' } });
    const sig = createHmac('sha512', 'sk_test_charitychain_secret').update(rawBody).digest('hex');
    expect(adapter.verifyWebhookSignature(rawBody, sig)).toBe(true);
    expect(adapter.verifyWebhookSignature(rawBody, 'bad-sig')).toBe(false);

    expect(
      createBankProvider({ enabled: true, provider: 'paystack', apiKey: 'sk_test_1' }).providerName
    ).toBe('paystack');
  });

  it('initiates Paystack hosted checkout and reconciles on refresh and webhook through paymentsService', async () => {
    const attemptState = {
      id: 'pay-bank-1',
      donationId: 'don-usd-1',
      provider: 'BANK',
      flow: 'BANK_CHECKOUT',
      status: 'PENDING',
      amount: new Prisma.Decimal('50'),
      currency: 'USD',
      providerRequestId: null,
      providerTransactionId: null,
      donation: {
        id: 'don-usd-1',
        channel: 'BANK',
        amount: { toString: () => '50' },
        currency: 'USD',
        trackingId: 'MAL-USD-1',
        status: 'CREATED',
        donorProfile: { userId: 'donor-1', user: { email: 'donor@example.org' } }
      }
    };

    const repository = {
      findDonation: vi.fn().mockResolvedValue(attemptState.donation),
      findAttemptByIdempotency: vi.fn().mockResolvedValue(null),
      createAttempt: vi.fn().mockResolvedValue(attemptState),
      transitionAttempt: vi.fn().mockImplementation(async (_id, _from, nextStatus, data) => {
        attemptState.status = nextStatus;
        Object.assign(attemptState, data);
        return attemptState;
      }),
      findAttempt: vi.fn().mockImplementation(async () => ({ ...attemptState })),
      findAttemptByProviderRequest: vi.fn().mockImplementation(async () => ({ ...attemptState })),
      findProviderEvent: vi.fn().mockResolvedValue(null),
      createProviderEvent: vi.fn().mockResolvedValue({ id: 'pe-1' }),
      completeProviderEvent: vi.fn().mockResolvedValue({}),
      rejectProviderEvent: vi.fn().mockResolvedValue({})
    };

    const donations = {
      requestPayment: vi.fn().mockImplementation(async () => {
        attemptState.donation.status = 'PAYMENT_REQUESTED';
      }),
      confirm: vi.fn().mockResolvedValue({}),
      reconcile: vi.fn().mockResolvedValue({}),
      fail: vi.fn().mockResolvedValue({}),
      markProviderPending: vi.fn().mockResolvedValue({}),
      get: vi.fn().mockImplementation(async () => ({
        ...attemptState.donation,
        status: 'RECONCILED',
        receipt: { receiptNumber: 'MRC-USD-1' }
      }))
    };

    const paystackFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: true,
          data: {
            authorization_url: 'https://checkout.paystack.com/pay-usd-session',
            reference: 'MAL-USD-1'
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: true,
          data: {
            id: 778898,
            reference: 'MAL-USD-1',
            status: 'abandoned',
            amount: 647500,
            gateway_response: 'Abandoned'
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: true,
          data: {
            id: 778899,
            reference: 'MAL-USD-1',
            status: 'success',
            amount: 647500,
            gateway_response: 'Approved'
          }
        })
      });

    const paystackAdapter = createPaystackBankAdapter({
      apiKey: 'sk_test_wh',
      webhookSecret: 'sk_test_wh',
      fetchImpl: paystackFetch
    });
    const providers = createPaymentProviderFactory({
      adapters: { MPESA: null, BANK: paystackAdapter }
    });

    const payments = createPaymentsService({
      repository,
      providers,
      donations,
      secretFor: () => 'bank-secret-key-for-tests-123456',
      bankConfig: { enabled: true, provider: 'paystack', apiKey: 'sk_test_wh', webhookSecret: 'sk_test_wh' }
    });

    const initiated = await payments.initiate(
      { user: { id: 'donor-1' }, permissions: [] },
      { donationId: 'don-usd-1', returnUrl: 'http://localhost:5173/donor/donate' },
      'idem-bank-1'
    );
    expect(initiated.checkoutMode).toBe('PAYSTACK_HOSTED');
    expect(initiated.checkoutUrl).toBe('https://checkout.paystack.com/pay-usd-session');
    expect(initiated.fxQuote).toMatchObject({ currency: 'USD', kesAmount: 6475 });

    // Abandoned checkout on Paystack must remain PENDING and NEVER permanently fail the donation
    const stillWaiting = await payments.refresh(
      { user: { id: 'donor-1' }, permissions: [] },
      'pay-bank-1'
    );
    expect(stillWaiting.status).toBe('PENDING');
    expect(donations.fail).not.toHaveBeenCalled();

    // Returning from Paystack with ?reference=MAL-USD-1 verifies live & settles the donation
    const verifiedReturn = await payments.verifyByReference(
      { user: { id: 'donor-1' }, permissions: [] },
      'MAL-USD-1'
    );
    expect(verifiedReturn.payment.status).toBe('SUCCEEDED');
    expect(verifiedReturn.donation.status).toBe('RECONCILED');
    expect(donations.confirm).toHaveBeenCalledWith(
      'don-usd-1',
      expect.objectContaining({ providerReceipt: '778899' })
    );
    expect(donations.reconcile).toHaveBeenCalledWith('don-usd-1');

    // Invalid Paystack signature fails closed
    await expect(
      payments.processPaystackWebhook({ event: 'charge.success' }, 'invalid', '{"event":"charge.success"}')
    ).rejects.toMatchObject({ code: 'CALLBACK_INVALID', statusCode: 401 });
  });

  it('reconciles non-KES donations with Chainlink FX KES conversion and syncs DonationLot + stablecoin FX', async () => {
    const syncPoolLot = vi.fn().mockResolvedValue({ id: 'lot-usd-1' });
    const donationRecord = {
      id: 'don-eur-1',
      amount: '20',
      currency: 'EUR',
      channel: 'BANK',
      purpose: 'UNRESTRICTED',
      purposeReference: null,
      status: 'CONFIRMED',
      trackingId: 'MAL-EUR-1',
      providerReference: 'BANK-EUR-1',
      providerReceipt: 'PAYSTACK-TX-99',
      confirmedAt: new Date('2026-12-03T10:00:00Z'),
      donorProfile: { userId: 'user-eu-1' },
      allocations: [],
      receipt: null
    };

    const repository = {
      findById: vi.fn().mockImplementation(async () => ({ ...donationRecord })),
      transition: vi.fn().mockImplementation(async (_id, _from, to, data) => {
        donationRecord.status = to;
        Object.assign(donationRecord, data);
        return donationRecord;
      }),
      syncPoolLot
    };
    const allocations = { allocate: vi.fn().mockResolvedValue({}) };
    const receipts = {
      issue: vi.fn().mockImplementation(async () => {
        donationRecord.receipt = { receiptNumber: 'MRC-EUR-01', evidenceDigest: 'ab'.repeat(32) };
        return donationRecord.receipt;
      })
    };
    const recognition = { recordMoney: vi.fn().mockResolvedValue({}) };
    const fxFeed = {
      quoteCurrency: vi.fn().mockResolvedValue({
        currency: 'EUR',
        amount: 20,
        kesPerUnit: 139.86,
        kesAmount: 2797.2,
        kesAmountMinor: '279720',
        source: 'CHAINLINK_FEED'
      })
    };

    const service = createMoneyDonationsService({
      repository,
      allocations,
      receipts,
      recognition,
      fxFeed
    });

    await service.reconcile('don-eur-1');
    expect(fxFeed.quoteCurrency).toHaveBeenCalledWith({ amount: 20, currency: 'EUR' });
    expect(recognition.recordMoney).toHaveBeenCalledWith(
      'user-eu-1',
      'don-eur-1',
      expect.objectContaining({})
    );
    expect(recognition.recordMoney.mock.calls[0][2].toString()).toBe('2797.2');
    expect(syncPoolLot).toHaveBeenCalledWith(
      expect.objectContaining({
        receiptCode: 'MRC-EUR-01',
        totalAmountMinor: 279720n,
        channel: 'BANK'
      })
    );

    const stablecoinDb = {
      donationLot: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'lot-crypto-1' })
      },
      outboxEvent: { create: vi.fn().mockResolvedValue({}) }
    };
    const stablecoin = createStablecoinService({
      database: stablecoinDb,
      fxFeed: { quoteCurrency: vi.fn().mockResolvedValue({ kesPerUnit: 131.25 }) }
    });
    const cryptoRes = await stablecoin.recordStablecoinDonation({
      txHash: `0x${'a'.repeat(64)}`,
      donorWallet: `0x${'b'.repeat(40)}`,
      tokenAmountUnits: '10000000'
    });
    expect(cryptoRes.fxRateKes).toBe(131.25);
    expect(cryptoRes.amountMinor).toBe('131250');
  });
});
