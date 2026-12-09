import { Router } from 'express';
import { validateRequest } from '../../middleware/validateRequest.js';
import { vettingController } from './vetting.controller.js';
import {
  createCriterionSchema,
  createVettingPolicySchema,
  criterionIdParamsSchema,
  listCriteriaQuerySchema,
  saveChecklistSchema,
  updateCriterionSchema,
  vettingApplicationParamsSchema,
  vettingRunParamsSchema,
} from './vetting.validation.js';

export function createVettingRouter(controller = vettingController) {
  const router = Router();
  router.get('/policy', controller.activePolicy);
  router.get('/policies', controller.listPolicies);
  router.post('/policy', validateRequest({ body: createVettingPolicySchema }), controller.createPolicy);
  router.get('/criteria', validateRequest({ query: listCriteriaQuerySchema }), controller.listCriteria);
  router.post('/criteria', validateRequest({ body: createCriterionSchema }), controller.createCriterion);
  router.patch(
    '/criteria/:criterionId',
    validateRequest({ params: criterionIdParamsSchema, body: updateCriterionSchema }),
    controller.updateCriterion
  );
  router.delete(
    '/criteria/:criterionId',
    validateRequest({ params: criterionIdParamsSchema }),
    controller.deleteCriterion
  );
  router.get(
    '/applications/:applicationId/checklist',
    validateRequest({ params: vettingApplicationParamsSchema }),
    controller.getChecklist
  );
  router.get(
    '/applications/:applicationId/student-evidence',
    validateRequest({ params: vettingApplicationParamsSchema }),
    controller.getStudentEvidence
  );
  router.put(
    '/applications/:applicationId/checklist',
    validateRequest({ params: vettingApplicationParamsSchema, body: saveChecklistSchema }),
    controller.saveChecklist
  );
  router.post(
    '/applications/:applicationId',
    validateRequest({ params: vettingApplicationParamsSchema }),
    controller.execute
  );
  router.get('/runs/:runId', validateRequest({ params: vettingRunParamsSchema }), controller.get);
  return router;
}

export const vettingRouter = createVettingRouter();
