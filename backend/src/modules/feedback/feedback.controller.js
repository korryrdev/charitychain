'use strict';

import { feedbackService } from './feedback.service.js';

export function createFeedbackController(service = feedbackService) {
  return {
    async meta(request, response) {
      response.set('Cache-Control', 'no-store');
      response.json(await service.getMeta(request.auth));
    },
    async list(request, response) {
      response.set('Cache-Control', 'no-store');
      response.json(await service.list(request.auth, request.validatedQuery ?? request.query));
    },
    async get(request, response) {
      response.set('Cache-Control', 'no-store');
      response.json(await service.getThread(request.auth, request.params.threadId));
    },
    async create(request, response) {
      response.status(201).json(await service.create(request.auth, request.body, request.auditContext));
    },
    async reply(request, response) {
      response
        .status(201)
        .json(await service.reply(request.auth, request.params.threadId, request.body, request.auditContext));
    },
    async markRead(request, response) {
      response.json(await service.markRead(request.auth, request.params.threadId));
    }
  };
}

export const feedbackController = createFeedbackController();
