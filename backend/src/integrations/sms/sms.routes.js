import { Router } from 'express';
import { integrationsConfig } from '../../config/integrations.js';
import { AuthorizationError } from '../../errors/AuthorizationError.js';
import { validateRequest } from '../../middleware/validateRequest.js';
import { inboundSmsController } from './inboundSms.controller.js';
import { africaTalkingInboundSchema } from './inboundSms.validation.js';

function requireInboundToken(request, _response, next) {
  const expected = integrationsConfig.sms.inboundWebhookToken;
  if (!expected || request.query.token !== expected) {
    return next(new AuthorizationError('SMS webhook is not authorized.'));
  }
  return next();
}

export function createSmsWebhookRouter(controller = inboundSmsController) {
  const router = Router();
  router.post('/africas-talking/inbound', requireInboundToken, validateRequest({ body: africaTalkingInboundSchema }), controller.africaTalking);
  return router;
}

export const smsWebhookRouter = createSmsWebhookRouter();
