import { confirmationsService } from '../../modules/confirmations/confirmations.service.js';

export function createInboundSmsController(service = confirmationsService) {
  return {
    async africaTalking(request, response, next) {
      try {
        const result = await service.respondToSms({
          from: request.body.from,
          text: request.body.text,
          ipAddress: request.ip,
          userAgent: request.get('user-agent')
        });
        response.status(200).type('text/plain').send(result.accepted ? 'Confirmation recorded.' : 'No active confirmation was changed.');
      } catch (error) {
        next(error);
      }
    }
  };
}

export const inboundSmsController = createInboundSmsController();
