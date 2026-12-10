'use strict';

import { Router } from 'express';
import { validateRequest } from '../../middleware/validateRequest.js';
import { blockchainAuditController } from './blockchainAudit.controller.js';
import { anchorParamsSchema, queueAnchorSchema } from './blockchainAudit.validation.js';

export function createBlockchainAuditRouter(controller = blockchainAuditController) {
  const router = Router();
  router.get('/ledger', controller.listLedger);
  router.post('/ledger/relay', controller.relayPending);
  router.get('/anchors', controller.list);
  router.post('/anchors', validateRequest({ body: queueAnchorSchema }), controller.queue);
  router.get('/anchors/:anchorId', validateRequest({ params: anchorParamsSchema }), controller.get);
  router.post('/anchors/:anchorId/submit', validateRequest({ params: anchorParamsSchema }), controller.submit);
  router.post('/anchors/:anchorId/monitor', validateRequest({ params: anchorParamsSchema }), controller.monitor);
  router.post('/digests/anchor', controller.anchorDigest);
  return router;
}

export const blockchainAuditRouter = createBlockchainAuditRouter();
