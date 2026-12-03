import { Router } from 'express';
import { PERMISSIONS } from '../../constants/permissions.js';
import { authorizeAny } from '../../middleware/authorize.js';
import { clerkOverviewService } from './clerkOverview.service.js';

export function createClerkOverviewRouter(service = clerkOverviewService) {
  const router = Router();
  router.get(
    '/overview',
    authorizeAny(
      PERMISSIONS.PHYSICAL_DONATION_RECORD,
      PERMISSIONS.PHYSICAL_DONATION_INSPECT,
      PERMISSIONS.CONFIRMATION_MANAGE,
      PERMISSIONS.INVENTORY_READ,
      PERMISSIONS.INVENTORY_MANAGE,
      PERMISSIONS.GOODS_COLLECTION_RECORD,
      PERMISSIONS.GOODS_COLLECTION_RELEASE
    ),
    async (request, response, next) => {
      try {
        response.set('Cache-Control', 'no-store');
        response.json(await service.getOverview(request.auth));
      } catch (error) {
        next(error);
      }
    }
  );
  return router;
}

export const clerkOverviewRouter = createClerkOverviewRouter();
