import { Router } from 'express';
import { idempotency } from '../../middleware/idempotency.js';
import { createRateLimit } from '../../middleware/rateLimit.js';
import { validateRequest } from '../../middleware/validateRequest.js';
import { moneyDonationsController } from './moneyDonations.controller.js';
import {
  createMoneyDonationSchema,
  donationIdParamsSchema,
  donationListQuerySchema,
  donationStatementQuerySchema,
  receiptDocumentQuerySchema,
  trackingLookupSchema
} from './moneyDonations.validation.js';

export function createMoneyDonationsRouter(controller = moneyDonationsController) {
  const router = Router();
  // Rotating a credential is rare for a real donor, so cap it well below the global limit.
  const reissueRateLimit = createRateLimit({ windowMs: 15 * 60 * 1000, maximumRequests: 10 });
  router.post('/', validateRequest({ body: createMoneyDonationSchema }), idempotency, controller.create);
  router.get('/', validateRequest({ query: donationListQuerySchema }), controller.listMine);
  router.get('/statement', validateRequest({ query: donationStatementQuerySchema }), controller.statementDocument);
  router.get(
    '/:donationId/receipt',
    validateRequest({ params: donationIdParamsSchema, query: receiptDocumentQuerySchema }),
    controller.receiptDocument
  );
  router.get('/:donationId/receipt/verify', validateRequest({ params: donationIdParamsSchema }), controller.verifyReceipt);
  // Deliberately no `idempotency` middleware: it caches the whole response, which would keep the
  // plaintext secret in the store for 24 hours.
  router.post(
    '/:donationId/verification-secret',
    reissueRateLimit,
    validateRequest({ params: donationIdParamsSchema }),
    controller.reissueVerificationSecret
  );
  router.get('/:donationId', validateRequest({ params: donationIdParamsSchema }), controller.get);
  return router;
}

export function createPublicMoneyDonationsRouter(controller = moneyDonationsController) {
  const router = Router();
  router.post('/track', validateRequest({ body: trackingLookupSchema }), controller.track);
  return router;
}

export const moneyDonationsRouter = createMoneyDonationsRouter();
export const publicMoneyDonationsRouter = createPublicMoneyDonationsRouter();
