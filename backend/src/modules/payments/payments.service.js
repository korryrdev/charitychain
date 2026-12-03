import { Prisma } from '@prisma/client';
import { AppError } from '../../errors/AppError.js';
import { ConflictError } from '../../errors/ConflictError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { moneyDonationsService } from '../moneyDonations/moneyDonations.service.js';
import { digestPayload, fingerprintDestination } from './paymentIdempotency.service.js';
import { paymentProviderFactory } from './paymentProviderFactory.js';
import { toPaymentAttempt } from './payments.mapper.js';
import { assertCanUseDonation, assertDonationPayable } from './payments.policy.js';
import { paymentsRepository } from './payments.repository.js';
import { assertProviderStatusApplicable, paymentStatusFields } from './paymentStatus.service.js';
import {
  providerEventSecret,
  signProviderEvent,
  verifyProviderEvent
} from './providerEvent.service.js';
import { stkPushQueryAdapter } from '../../integrations/mpesa/stkPushQuery.adapter.js';
import { classifyMpesaResult } from '../../integrations/mpesa/mpesaResultCodes.js';
import { integrationsConfig } from '../../config/integrations.js';
import { createPaystackBankAdapter } from '../../integrations/bank/paystackBank.adapter.js';

function notFound(message = 'Payment not found.') {
  return new AppError({ message, code: ERROR_CODES.RESOURCE_NOT_FOUND, statusCode: 404 });
}

function wait(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

const terminalPaymentStatuses = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED']);

export function createPaymentsService({
  repository = paymentsRepository,
  providers = paymentProviderFactory,
  donations = moneyDonationsService,
  secretFor = providerEventSecret,
  stkQuery = stkPushQueryAdapter,
  bankConfig = integrationsConfig.bank,
  verifyMaxAttempts = 3,
  verifyRetryDelayMs = 2_000
} = {}) {
  async function recordStkTerminalResult(service, attempt, classification, eventType, occurredAt = new Date()) {
    const payload = {
      eventId: `${attempt.providerRequestId}:${eventType}:${classification.code}`,
      eventType,
      providerRequestId: attempt.providerRequestId,
      status: classification.status,
      ...(classification.status === 'SUCCEEDED'
        ? { amount: attempt.amount.toNumber(), currency: attempt.currency }
        : {}),
      resultCode: classification.code,
      resultMessage: classification.message,
      occurredAt
    };
    return service.processProviderEvent(
      'MPESA',
      payload,
      signProviderEvent(payload, secretFor('MPESA'))
    );
  }

  return {
    async initiate(auth, input, idempotencyKey) {
      const donation = await repository.findDonation(input.donationId);
      if (!donation) throw notFound('Donation not found.');
      assertCanUseDonation(auth, donation);
      const { provider, flow, adapter } = providers.forDonation(donation);
      if (flow === 'STK_PUSH' && !input.phoneNumber)
        throw new ConflictError('A phone number is required for M-Pesa STK Push.');
      const requestPayloadDigest = digestPayload({
        donationId: donation.id,
        amount: donation.amount.toString(),
        currency: donation.currency,
        flow,
        returnUrl: input.returnUrl ?? null,
        destinationFingerprint: fingerprintDestination(input.phoneNumber)
      });
      const replay = await repository.findAttemptByIdempotency(donation.id, idempotencyKey);
      if (replay) {
        if (replay.requestPayloadDigest !== requestPayloadDigest)
          throw new ConflictError('Payment idempotency key conflicts with another request.', {
            code: ERROR_CODES.IDEMPOTENCY_CONFLICT
          });
        return toPaymentAttempt(replay);
      }
      assertDonationPayable(donation);
      let attempt;
      try {
        attempt = await repository.createAttempt({
          donationId: donation.id,
          provider,
          flow,
          amount: donation.amount,
          currency: donation.currency,
          idempotencyKey,
          destinationFingerprint: fingerprintDestination(input.phoneNumber),
          requestPayloadDigest
        });
      } catch (error) {
        if (error.code !== 'P2002') throw error;
        const existing = await repository.findAttemptByIdempotency(donation.id, idempotencyKey);
        if (!existing || existing.requestPayloadDigest !== requestPayloadDigest)
          throw new ConflictError('Payment idempotency key conflicts with another request.', {
            code: ERROR_CODES.IDEMPOTENCY_CONFLICT
          });
        return toPaymentAttempt(existing);
      }
      try {
        const response = await adapter.initiate({
          attempt,
          donation,
          phoneNumber: input.phoneNumber,
          returnUrl: input.returnUrl
        });
        await donations.requestPayment(donation.id, response.providerRequestId);
        attempt = await repository.transitionAttempt(
          attempt.id,
          ['INITIATED'],
          response.status === 'PENDING' ? 'PENDING' : 'SUBMITTED',
          {
            providerRequestId: response.providerRequestId,
            responseCode: response.responseCode,
            responseMessage: response.responseMessage,
            submittedAt: new Date()
          }
        );
        return {
          ...toPaymentAttempt(attempt),
          ...(response.checkoutUrl ? { checkoutUrl: response.checkoutUrl } : {}),
          ...(response.checkoutMode ? { checkoutMode: response.checkoutMode } : {}),
          ...(response.fxQuote ? { fxQuote: response.fxQuote } : {})
        };
      } catch (error) {
        await repository.transitionAttempt(attempt.id, ['INITIATED'], 'FAILED', {
          responseCode: error.code ?? 'INITIATION_FAILED',
          responseMessage: error.message,
          failedAt: new Date()
        });
        throw error;
      }
    },
    async get(auth, id) {
      const attempt = await repository.findAttempt(id);
      if (!attempt) throw notFound();
      assertCanUseDonation(auth, attempt.donation);
      return toPaymentAttempt(attempt);
    },
    async refresh(auth, id) {
      const attempt = await repository.findAttempt(id);
      if (!attempt) throw notFound();
      assertCanUseDonation(auth, attempt.donation);
      if (terminalPaymentStatuses.has(attempt.status)) return toPaymentAttempt(attempt);

      if (attempt.provider === 'BANK') {
        if (!attempt.providerRequestId) {
          throw new ConflictError('Bank payment reference is missing.');
        }
        const { adapter } = providers.forDonation(attempt.donation);
        if (typeof adapter.reconcile !== 'function') {
          return toPaymentAttempt(attempt);
        }
        const verified = await adapter.reconcile({
          providerTransactionId: attempt.providerTransactionId,
          reference: attempt.providerRequestId
        });
        if (verified.status === 'SUCCEEDED' || verified.status === 'FAILED') {
          const payload = {
            eventId: `${attempt.providerRequestId}:BANK_VERIFY:${verified.status}`,
            eventType: 'BANK_VERIFY',
            providerRequestId: attempt.providerRequestId,
            providerTransactionId: verified.providerTransactionId ?? attempt.providerRequestId,
            status: verified.status,
            ...(verified.status === 'SUCCEEDED'
              ? { amount: attempt.amount.toNumber(), currency: attempt.currency }
              : {}),
            resultCode: verified.resultCode ?? verified.status,
            resultMessage: verified.resultMessage ?? 'Card checkout verified.',
            occurredAt: new Date()
          };
          await this.processProviderEvent(
            'BANK',
            payload,
            signProviderEvent(payload, secretFor('BANK'))
          );
        }
        return toPaymentAttempt(await repository.findAttempt(id));
      }

      if (attempt.provider !== 'MPESA' || attempt.flow !== 'STK_PUSH' || !attempt.providerRequestId)
        throw new ConflictError('Only M-Pesa STK or bank checkout payments can be refreshed.');

      const query = await stkQuery.query({ checkoutRequestId: attempt.providerRequestId });
      const classification = classifyMpesaResult(query.resultCode, query.resultMessage);
      if (!query.resultCode || classification.status === 'PENDING') {
        return toPaymentAttempt(attempt);
      }

      await recordStkTerminalResult(this, attempt, classification, 'STK_QUERY_RESULT');
      return toPaymentAttempt(await repository.findAttempt(id));
    },
    async completeSandboxBankPayment(auth, id, { outcome = 'SUCCEEDED', cardLast4 = '4242', cardBrand = 'VISA' } = {}) {
      if (bankConfig.provider !== 'sandbox' || !bankConfig.enabled) {
        throw new ConflictError('Sandbox card completion is only available when BANK_PROVIDER=sandbox and enabled.');
      }
      const attempt = await repository.findAttempt(id);
      if (!attempt) throw notFound();
      assertCanUseDonation(auth, attempt.donation);
      if (attempt.provider !== 'BANK') {
        throw new ConflictError('Sandbox card completion applies only to international card / bank checkouts.');
      }
      if (terminalPaymentStatuses.has(attempt.status)) {
        return toPaymentAttempt(attempt);
      }

      const reference = attempt.providerRequestId || `BANK-${attempt.id}`;
      const payload = {
        eventId: `${reference}:SANDBOX_CARD:${outcome}`,
        eventType: 'SANDBOX_CARD_CHECKOUT',
        providerRequestId: reference,
        providerTransactionId: `TX-${cardBrand}-${cardLast4}-${attempt.id.slice(0, 8).toUpperCase()}`,
        status: outcome,
        ...(outcome === 'SUCCEEDED'
          ? { amount: attempt.amount.toNumber(), currency: attempt.currency }
          : {}),
        resultCode: outcome === 'SUCCEEDED' ? 'CARD_APPROVED' : 'CARD_DECLINED',
        resultMessage:
          outcome === 'SUCCEEDED'
            ? `Sandbox ${cardBrand} •••• ${cardLast4} approved.`
            : `Sandbox ${cardBrand} •••• ${cardLast4} was declined.`,
        occurredAt: new Date()
      };
      await this.processProviderEvent(
        'BANK',
        payload,
        signProviderEvent(payload, secretFor('BANK'))
      );
      return toPaymentAttempt(await repository.findAttempt(id));
    },
    async processPaystackWebhook(body, signature, rawBody) {
      const adapter = createPaystackBankAdapter({
        apiKey: bankConfig.apiKey,
        webhookSecret: bankConfig.webhookSecret,
        baseUrl: bankConfig.paystackBaseUrl
      });
      if (!adapter.verifyWebhookSignature(rawBody ?? JSON.stringify(body ?? {}), signature)) {
        throw new AppError({
          message: 'Invalid Paystack webhook signature.',
          code: ERROR_CODES.CALLBACK_INVALID,
          statusCode: 401,
          expose: true
        });
      }

      const eventName = String(body?.event || '');
      const reference = body?.data?.reference;
      if (!reference || (eventName !== 'charge.success' && eventName !== 'charge.failed')) {
        return { accepted: true, ignored: true };
      }

      const attempt = await repository.findAttemptByProviderRequest(reference);
      if (!attempt || attempt.provider !== 'BANK') {
        throw notFound('Paystack payment reference was not found.');
      }

      const status = eventName === 'charge.success' ? 'SUCCEEDED' : 'FAILED';
      const payload = {
        eventId: `paystack:${reference}:${body?.data?.id ?? eventName}`,
        eventType: eventName,
        providerRequestId: reference,
        providerTransactionId: body?.data?.id ? String(body.data.id) : reference,
        status,
        ...(status === 'SUCCEEDED'
          ? { amount: attempt.amount.toNumber(), currency: attempt.currency }
          : {}),
        resultCode: status === 'SUCCEEDED' ? 'PAYSTACK_SUCCESS' : 'PAYSTACK_FAILED',
        resultMessage: body?.data?.gateway_response || eventName,
        occurredAt: body?.data?.paid_at ? new Date(body.data.paid_at) : new Date()
      };
      return this.processProviderEvent(
        'BANK',
        payload,
        signProviderEvent(payload, secretFor('BANK'))
      );
    },
    async reconcilePendingStk({
      minAgeMs = 20_000,
      staleAfterMs = 5 * 60_000,
      batchSize = 10,
      now = () => new Date()
    } = {}) {
      if (typeof repository.listPendingStkAttempts !== 'function') {
        return { checked: 0, settled: 0, expired: 0, errors: 0 };
      }
      const currentTime = now();
      const createdBefore = new Date(currentTime.getTime() - minAgeMs);
      const pending = await repository.listPendingStkAttempts({ createdBefore, take: batchSize });
      let checked = 0;
      let settled = 0;
      let expired = 0;
      let errors = 0;

      for (const attempt of pending) {
        checked += 1;
        let queryFailed = false;
        let settledHere = false;

        try {
          const query = await stkQuery.query({ checkoutRequestId: attempt.providerRequestId });
          const classification = classifyMpesaResult(query.resultCode, query.resultMessage);
          if (query.resultCode && classification.status !== 'PENDING') {
            await recordStkTerminalResult(
              this,
              attempt,
              classification,
              'STK_BACKGROUND_QUERY',
              currentTime
            );
            settled += 1;
            settledHere = true;
          }
        } catch {
          queryFailed = true;
          errors += 1;
        }

        if (!settledHere) {
          const referenceTime = new Date(attempt.submittedAt ?? attempt.createdAt).getTime();
          if (currentTime.getTime() - referenceTime >= staleAfterMs) {
            try {
              await recordStkTerminalResult(
                this,
                attempt,
                {
                  code: '1037',
                  status: 'FAILED',
                  message:
                    'M-Pesa STK prompt timed out before provider confirmation was received.'
                },
                'STK_TIMEOUT_EXPIRED',
                currentTime
              );
              expired += 1;
            } catch {
              if (!queryFailed) errors += 1;
            }
          }
        }
      }

      return { checked, settled, expired, errors };
    },
    async listForDonation(auth, donationId) {
      const donation = await repository.findDonation(donationId);
      if (!donation) throw notFound('Donation not found.');
      assertCanUseDonation(auth, donation);
      return (await repository.listForDonation(donationId)).map(toPaymentAttempt);
    },
    async processMpesaCallback(payload) {
      const attempt = await repository.findAttemptByProviderRequest(payload.providerRequestId);
      if (!attempt || attempt.provider !== 'MPESA' || attempt.flow !== 'STK_PUSH') {
        throw notFound('M-Pesa checkout reference was not found.');
      }

      let query;
      for (let attemptNumber = 1; attemptNumber <= verifyMaxAttempts; attemptNumber += 1) {
        try {
          query = await stkQuery.query({ checkoutRequestId: payload.providerRequestId });
          if (query.resultCode !== null || attemptNumber >= verifyMaxAttempts) break;
        } catch (error) {
          if (!error?.retryable || attemptNumber >= verifyMaxAttempts) throw error;
        }
        await wait(verifyRetryDelayMs);
      }

      if (!query || query.resultCode !== payload.resultCode) {
        throw new AppError({
          message: 'M-Pesa could not confirm the STK Push callback.',
          code: ERROR_CODES.INTEGRATION_RESPONSE_INVALID,
          statusCode: 503,
          expose: true,
          retryable: true
        });
      }

      const classification = classifyMpesaResult(payload.resultCode, payload.resultMessage);
      const normalizedPayload = {
        ...payload,
        status: classification.status,
        resultMessage: classification.message
      };
      return this.processProviderEvent(
        'MPESA',
        normalizedPayload,
        signProviderEvent(normalizedPayload, secretFor('MPESA'))
      );
    },
    async processProviderEvent(providerName, payload, signature) {
      const provider = providerName.toUpperCase();
      const verification = verifyProviderEvent(payload, signature, secretFor(provider));
      let event = await repository.findProviderEvent(provider, payload.eventId);
      if (event && event.payloadDigest !== verification.payloadDigest)
        throw new ConflictError('Provider event identifier was reused with a different payload.', {
          code: ERROR_CODES.CALLBACK_DUPLICATE
        });
      if (event?.processingStatus === 'PROCESSED') return { accepted: true, duplicate: true };
      let attempt = await repository.findAttemptByProviderRequest(payload.providerRequestId);
      if (!attempt) {
        const directDonation = await repository.findDonationByTrackingId(payload.providerRequestId);
        const expectedChannel = provider === 'MPESA' ? 'MPESA_PAYBILL' : 'BANK';
        if (
          !directDonation ||
          directDonation.channel !== expectedChannel ||
          directDonation.status !== 'CREATED'
        )
          throw notFound('Payment provider reference was not found.');
        attempt = await repository.createAttempt({
          donationId: directDonation.id,
          provider,
          flow: provider === 'MPESA' ? 'C2B' : 'BANK_TRANSFER',
          status: 'PENDING',
          amount: directDonation.amount,
          currency: directDonation.currency,
          idempotencyKey: `provider-event:${payload.eventId}`,
          requestPayloadDigest: verification.payloadDigest,
          providerRequestId: payload.providerRequestId,
          submittedAt: new Date()
        });
        await donations.requestPayment(directDonation.id, payload.providerRequestId);
        attempt = await repository.findAttempt(attempt.id);
      }
      if (attempt.provider !== provider)
        throw notFound('Payment provider reference was not found.');
      if (!event)
        event = await repository.createProviderEvent({
          paymentAttemptId: attempt.id,
          provider,
          providerEventId: payload.eventId,
          eventType: payload.eventType,
          payloadDigest: verification.payloadDigest,
          signatureDigest: verification.signatureDigest
        });
      try {
        assertProviderStatusApplicable(attempt, payload.status);
        if (terminalPaymentStatuses.has(attempt.status)) {
          await repository.completeProviderEvent(event.id, {
            resultCode: payload.resultCode,
            resultMessage: payload.resultMessage
          });
          return { accepted: true, duplicate: false };
        }
        if (payload.status === 'SUCCEEDED') {
          if (
            !payload.amount ||
            !new Prisma.Decimal(payload.amount).equals(attempt.amount) ||
            payload.currency !== attempt.currency
          )
            throw new ConflictError(
              'Provider amount or currency does not match the payment attempt.',
              { code: ERROR_CODES.RECONCILIATION_MISMATCH }
            );
          await donations.confirm(attempt.donationId, {
            amount: payload.amount,
            providerReference: payload.providerRequestId,
            providerReceipt: payload.providerTransactionId,
            confirmedAt: payload.occurredAt
          });
          await donations.reconcile(attempt.donationId);
        } else if (payload.status === 'PENDING' && attempt.donation.status === 'PAYMENT_REQUESTED')
          await donations.markProviderPending(attempt.donationId);
        else if (payload.status === 'FAILED' || payload.status === 'CANCELLED')
          await donations.fail(
            attempt.donationId,
            payload.resultCode ??
              (payload.status === 'CANCELLED' ? 'USER_CANCELLED' : 'PROVIDER_FAILED'),
            payload.resultMessage ??
              (payload.status === 'CANCELLED'
                ? 'The user cancelled the payment.'
                : 'Provider rejected payment.')
          );
        await repository.transitionAttempt(
          attempt.id,
          ['SUBMITTED', 'PENDING', 'INITIATED'],
          payload.status,
          {
            providerTransactionId: payload.providerTransactionId,
            responseCode: payload.resultCode,
            responseMessage: payload.resultMessage,
            ...paymentStatusFields(payload.status, payload)
          }
        );
        await repository.completeProviderEvent(event.id, {
          resultCode: payload.resultCode,
          resultMessage: payload.resultMessage
        });
        return { accepted: true, duplicate: false };
      } catch (error) {
        await repository.rejectProviderEvent(
          event.id,
          error.code ?? 'PROCESSING_FAILED',
          error.message
        );
        throw error;
      }
    }
  };
}

export const paymentsService = createPaymentsService();
