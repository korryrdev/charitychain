'use strict';

import { Router } from 'express';
import { requestAuditContext } from '../../middleware/auditContext.js';
import { auditLogsService } from '../auditLogs/auditLogs.service.js';
import { itemsService } from './items.service.js';
import { validateRequest } from '../../middleware/validateRequest.js';
import { createItemDonationSchema, issueInventorySchema } from './items.validation.js';
import { authorize, authorizeAny } from '../../middleware/authorize.js';
import { PERMISSIONS } from '../../constants/permissions.js';

export function createItemsRouter(service = itemsService, auditLogs = auditLogsService) {
  const router = Router();

  router.get(
    '/',
    authorizeAny(PERMISSIONS.INVENTORY_READ, PERMISSIONS.ITEM_LOG_CREATE, PERMISSIONS.ITEM_ISSUE),
    async (req, res, next) => {
      try {
        const items = await service.listItems();
        res.status(200).json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/',
    authorize(PERMISSIONS.ITEM_LOG_CREATE),
    validateRequest({ body: createItemDonationSchema }),
    async (req, res, next) => {
      try {
        const result = await service.logItemDonation({
          ...req.body,
          loggedByUserId: req.auth.user.id,
        });
        await auditLogs.recordFromContext(requestAuditContext(req), {
          action: 'ITEM_LOT_LOGGED',
          entityType: 'DONATION_LOT',
          entityId: result.lot.id,
          after: {
            receiptCode: result.lot.receiptCode,
            earmark: result.lot.earmark,
            quantity: req.body.quantity,
          },
          reason: 'In-kind item drop-off recorded and queued for ledger anchoring',
        });
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/issue',
    authorize(PERMISSIONS.ITEM_ISSUE),
    validateRequest({ body: issueInventorySchema }),
    async (req, res, next) => {
      try {
        const result = await service.issueItemsToCase({
          ...req.body,
          actorUserId: req.auth.user.id,
        });
        await auditLogs.recordFromContext(requestAuditContext(req), {
          action: 'ITEM_LOT_ISSUED',
          entityType: 'MALKIA_CASE',
          entityId: result.caseId,
          after: {
            caseNumber: result.caseNumber,
            itemId: result.itemId,
            quantityIssued: result.quantityIssued,
          },
          reason: req.body.notes || 'In-kind stock issued to verified student case',
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

export const itemsRouter = createItemsRouter();
export default itemsRouter;

