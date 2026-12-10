import { Router } from 'express';
import { PERMISSIONS } from '../../constants/permissions.js';
import { authorize } from '../../middleware/authorize.js';
import { idempotency } from '../../middleware/idempotency.js';
import { validateRequest } from '../../middleware/validateRequest.js';
import { physicalDeclarationsController } from './physicalDeclarations.controller.js';
import {
  createDeclarationSchema,
  declarationIdParamsSchema,
  declarationListQuerySchema,
  rejectDeclarationSchema,
  verifyDeclarationSchema
} from './physicalDeclarations.validation.js';

export function createPhysicalDeclarationsRouter(controller = physicalDeclarationsController) {
  const router = Router();
  // Donors declare what they plan to bring; clerks list, strictly confirm, or reject with reason.
  router.post(
    '/',
    authorize(PERMISSIONS.DONATION_CREATE),
    validateRequest({ body: createDeclarationSchema }),
    idempotency,
    controller.create
  );
  router.get(
    '/',
    authorize(PERMISSIONS.PHYSICAL_DONATION_RECORD),
    validateRequest({ query: declarationListQuerySchema }),
    controller.list
  );
  router.post(
    '/:declarationId/verify',
    authorize(PERMISSIONS.PHYSICAL_DONATION_RECORD),
    validateRequest({ params: declarationIdParamsSchema, body: verifyDeclarationSchema }),
    controller.verify
  );
  router.post(
    '/:declarationId/reject',
    authorize(PERMISSIONS.PHYSICAL_DONATION_RECORD),
    validateRequest({ params: declarationIdParamsSchema, body: rejectDeclarationSchema }),
    controller.reject
  );
  return router;
}

export const physicalDeclarationsRouter = createPhysicalDeclarationsRouter();
