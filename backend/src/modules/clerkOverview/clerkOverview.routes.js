import { Router } from 'express';
import { PERMISSIONS } from '../../constants/permissions.js';
import { authorizeAny } from '../../middleware/authorize.js';
import { clerkOverviewService } from './clerkOverview.service.js';

const CLERK_PERMISSIONS = [
  PERMISSIONS.PHYSICAL_DONATION_RECORD,
  PERMISSIONS.PHYSICAL_DONATION_INSPECT,
  PERMISSIONS.CONFIRMATION_MANAGE,
  PERMISSIONS.INVENTORY_READ,
  PERMISSIONS.INVENTORY_MANAGE,
  PERMISSIONS.GOODS_COLLECTION_RECORD,
  PERMISSIONS.GOODS_COLLECTION_RELEASE
];

export function createClerkOverviewRouter(service = clerkOverviewService) {
  const router = Router();
  router.get(
    '/overview',
    authorizeAny(...CLERK_PERMISSIONS),
    async (request, response, next) => {
      try {
        response.set('Cache-Control', 'no-store');
        response.json(await service.getOverview(request.auth));
      } catch (error) {
        next(error);
      }
    }
  );
  router.get(
    '/reports/:reportType',
    authorizeAny(...CLERK_PERMISSIONS),
    async (request, response, next) => {
      try {
        const format = String(request.query.format ?? 'pdf');
        const exported = await service.downloadReport(request.auth, {
          reportType: request.params.reportType,
          format
        });
        response.set('Cache-Control', 'no-store');
        response.set('Content-Type', exported.contentType);
        response.set('Content-Disposition', `attachment; filename="${exported.filename}"`);
        response.status(200).send(exported.buffer);
      } catch (error) {
        next(error);
      }
    }
  );
  return router;
}

export const clerkOverviewRouter = createClerkOverviewRouter();
