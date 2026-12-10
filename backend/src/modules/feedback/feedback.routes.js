'use strict';

import { Router } from 'express';
import { validateRequest } from '../../middleware/validateRequest.js';
import { feedbackController } from './feedback.controller.js';
import {
  createFeedbackSchema,
  listFeedbackQuerySchema,
  replyFeedbackSchema,
  threadIdParamSchema
} from './feedback.validation.js';

const asyncRoute = (fn) => (request, response, next) =>
  Promise.resolve(fn(request, response, next)).catch(next);

export function createFeedbackRouter(controller = feedbackController) {
  const router = Router();
  router.get('/meta', asyncRoute(controller.meta));
  router.get('/', validateRequest({ query: listFeedbackQuerySchema }), asyncRoute(controller.list));
  router.post('/', validateRequest({ body: createFeedbackSchema }), asyncRoute(controller.create));
  router.get('/:threadId', validateRequest({ params: threadIdParamSchema }), asyncRoute(controller.get));
  router.post(
    '/:threadId/replies',
    validateRequest({ params: threadIdParamSchema, body: replyFeedbackSchema }),
    asyncRoute(controller.reply)
  );
  router.post(
    '/:threadId/read',
    validateRequest({ params: threadIdParamSchema }),
    asyncRoute(controller.markRead)
  );
  return router;
}

export const feedbackRouter = createFeedbackRouter();
