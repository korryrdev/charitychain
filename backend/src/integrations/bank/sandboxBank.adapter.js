import { randomUUID } from 'node:crypto';
import { fxFeedService } from '../chainlink/fxFeed.service.js';

export function createSandboxBankAdapter({ fxFeed = fxFeedService } = {}) {
  return Object.freeze({
    providerName: 'sandbox',
    async initiate({ donation } = {}) {
      const fxQuote = donation
        ? await fxFeed.quoteCurrency({
            amount: Number(donation.amount),
            currency: donation.currency || 'KES'
          })
        : null;

      return {
        providerRequestId: `BANK-${randomUUID()}`,
        status: 'PENDING',
        responseCode: 'ACCEPTED',
        responseMessage: 'Sandbox international card checkout accepted',
        checkoutMode: 'SANDBOX_CARD',
        ...(fxQuote ? { fxQuote } : {})
      };
    },
    async reconcile({ providerTransactionId, reference }) {
      return {
        provider: 'sandbox',
        providerTransactionId,
        providerRequestId: reference,
        status: 'PENDING'
      };
    }
  });
}

export const sandboxBankAdapter = createSandboxBankAdapter();
