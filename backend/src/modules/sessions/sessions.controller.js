import { sessionsService } from './sessions.service.js';
import { auditLogsService } from '../auditLogs/auditLogs.service.js';

function auditContext(request) {
  return {
    actorId: request.auth.user.id,
    requestId: request.id,
    requestMethod: request.method,
    requestPath: request.originalUrl,
    ipAddress: request.ip,
    userAgent: request.get?.('user-agent')
  };
}

export function createSessionsController(
  service = sessionsService,
  auditLogs = auditLogsService
) {
  const handle = (operation) => async (request, response, next) => {
    try {
      await operation(request, response);
    } catch (error) {
      next(error);
    }
  };
  return {
    listMine: handle(async (req, res) => res.json({ sessions: await service.list(req.auth) })),
    listForUser: handle(async (req, res) =>
      res.json({ sessions: await service.list(req.auth, req.params.userId) })
    ),
    revoke: handle(async (req, res) => {
      await service.revoke(req.auth, req.params.sessionId);
      await auditLogs.recordFromContext(auditContext(req), {
        action: 'SESSION_REVOKED',
        entityType: 'SESSION',
        entityId: req.params.sessionId,
        reason: 'Session revoked via security workspace'
      });
      res.status(204).end();
    }),
    revokeAll: handle(async (req, res) => {
      await service.revokeAll(req.auth, req.params.userId, req.body.exceptCurrent);
      await auditLogs.recordFromContext(auditContext(req), {
        action: 'SESSIONS_REVOKED_ALL',
        entityType: 'SESSION',
        entityId: req.params.userId,
        after: { exceptCurrent: Boolean(req.body?.exceptCurrent) },
        reason: 'All user sessions revoked'
      });
      res.status(204).end();
    })
  };
}

export const sessionsController = createSessionsController();
