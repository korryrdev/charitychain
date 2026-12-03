'use strict';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../errors/AppError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { fxFeedService as defaultFxFeed } from '../chainlink/fxFeed.service.js';

/**
 * Paystack Test/Live international card & bank checkout adapter.
 * Converts international currencies (USD/EUR/GBP) into KES using the Chainlink FX feed
 * so Paystack Kenya accounts can accept international Visa/Mastercard checkouts cleanly.
 */
export function createPaystackBankAdapter({
  apiKey,
  webhookSecret,
  baseUrl = 'https://api.paystack.co',
  fxFeed = defaultFxFeed,
  fetchImpl = fetch
} = {}) {
  const secretKey = apiKey || '';
  const signingSecret = webhookSecret || secretKey;

  async function initiate({ attempt, donation, returnUrl }) {
    if (!secretKey) {
      throw new AppError({
        message: 'Paystack API key is not configured.',
        code: ERROR_CODES.INTEGRATION_UNAVAILABLE,
        statusCode: 503,
        expose: true
      });
    }

    const quote = await fxFeed.quoteCurrency({
      amount: Number(donation.amount),
      currency: donation.currency || 'KES'
    });
    const kesSubunits = Math.max(100, Number(quote.kesAmountMinor));
    const reference = attempt.providerRequestId || donation.trackingId || attempt.id;
    const donorEmail =
      donation.donorProfile?.user?.email ||
      `donor.${String(donation.trackingId || attempt.id).toLowerCase()}@charitychain.org`;

    const response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/transaction/initialize`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: donorEmail,
        amount: kesSubunits,
        currency: 'KES',
        reference,
        ...(returnUrl ? { callback_url: returnUrl } : {}),
        metadata: {
          donationId: donation.id,
          trackingId: donation.trackingId,
          originalCurrency: quote.currency,
          originalAmount: donation.amount.toString(),
          fxRateKes: quote.kesPerUnit,
          fxSource: quote.source
        }
      })
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body?.status || !body?.data?.authorization_url) {
      throw new AppError({
        message: body?.message || 'Paystack checkout initialization failed.',
        code: ERROR_CODES.INTEGRATION_UNAVAILABLE,
        statusCode: 502,
        expose: true,
        retryable: response.status >= 500
      });
    }

    return {
      providerRequestId: body.data.reference || reference,
      status: 'PENDING',
      responseCode: 'PAYSTACK_INITIALIZED',
      responseMessage: 'Paystack international card checkout ready.',
      checkoutUrl: body.data.authorization_url,
      checkoutMode: 'PAYSTACK_HOSTED',
      fxQuote: quote
    };
  }

  async function reconcile({ providerTransactionId, reference }) {
    if (!secretKey) {
      return {
        provider: 'paystack',
        providerTransactionId,
        providerRequestId: reference,
        status: 'PENDING'
      };
    }

    const lookupRef = reference || providerTransactionId;
    const response = await fetchImpl(
      `${baseUrl.replace(/\/$/, '')}/transaction/verify/${encodeURIComponent(lookupRef)}`,
      {
        headers: {
          Authorization: `Bearer ${secretKey}`
        }
      }
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body?.status || !body?.data) {
      throw new AppError({
        message: body?.message || 'Unable to verify Paystack transaction.',
        code: ERROR_CODES.INTEGRATION_UNAVAILABLE,
        statusCode: 502,
        expose: true,
        retryable: response.status >= 500
      });
    }

    const tx = body.data;
    const rawStatus = String(tx.status || '').toLowerCase();
    // Paystack returns "abandoned" before the customer submits checkout details; keep it PENDING
    // so background/manual checks never mark an active checkout session as permanently FAILED.
    const normalizedStatus =
      rawStatus === 'success'
        ? 'SUCCEEDED'
        : rawStatus === 'failed' || rawStatus === 'reversed'
          ? 'FAILED'
          : 'PENDING';

    return {
      provider: 'paystack',
      providerTransactionId: tx.id ? String(tx.id) : providerTransactionId,
      providerRequestId: tx.reference || lookupRef,
      status: normalizedStatus,
      settledKesMinor: tx.amount != null ? String(tx.amount) : null,
      resultCode: rawStatus ? rawStatus.toUpperCase() : 'PENDING',
      resultMessage:
        rawStatus === 'abandoned'
          ? 'Awaiting checkout completion on Paystack.'
          : tx.gateway_response || tx.status || 'Paystack transaction status'
    };
  }

  function verifyWebhookSignature(rawBody, signatureHeader) {
    if (!signingSecret || !signatureHeader) return false;
    const expected = createHmac('sha512', signingSecret).update(rawBody).digest('hex');
    const actual = String(signatureHeader).trim();
    if (expected.length !== actual.length) return false;
    return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(actual, 'utf8'));
  }

  return Object.freeze({
    providerName: 'paystack',
    initiate,
    reconcile,
    verifyWebhookSignature
  });
}
