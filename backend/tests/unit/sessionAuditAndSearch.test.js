import { describe, expect, it, vi } from 'vitest';
import { createSessionsController } from '../../src/modules/sessions/sessions.controller.js';
import { createAuditLogsService } from '../../src/modules/auditLogs/auditLogs.service.js';

describe('sessionsController audit logging and auditLogsService free-text search', () => {
  it('records SESSION_REVOKED when revoking a session', async () => {
    const mockService = {
      list: vi.fn(),
      revoke: vi.fn().mockResolvedValue(undefined),
      revokeAll: vi.fn().mockResolvedValue(undefined)
    };
    const mockAudit = {
      recordFromContext: vi.fn().mockResolvedValue({ id: 'audit-1', sequence: '1' })
    };

    const controller = createSessionsController(mockService, mockAudit);
    const req = {
      auth: { user: { id: 'admin-1' }, session: { id: 'sess-current' } },
      params: { sessionId: 'sess-other' },
      id: 'req-123',
      method: 'DELETE',
      originalUrl: '/api/v1/sessions/sess-other',
      ip: '127.0.0.1',
      get: () => 'VitestAgent'
    };
    const res = {
      status: vi.fn().mockReturnThis(),
      end: vi.fn()
    };
    const next = vi.fn();

    await controller.revoke(req, res, next);

    expect(mockService.revoke).toHaveBeenCalledWith(req.auth, 'sess-other');
    expect(mockAudit.recordFromContext).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        requestId: 'req-123',
        requestMethod: 'DELETE'
      }),
      expect.objectContaining({
        action: 'SESSION_REVOKED',
        entityType: 'SESSION',
        entityId: 'sess-other'
      })
    );
    expect(res.status).toHaveBeenCalledWith(204);
    expect(res.end).toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('passes trimmed q search query and pagination to auditLogsRepository.list', async () => {
    const mockRepo = {
      list: vi.fn().mockResolvedValue([[], 0]),
      all: vi.fn().mockResolvedValue([]),
      append: vi.fn()
    };
    const service = createAuditLogsService({ repository: mockRepo });
    const auth = {
      user: { id: 'admin-1' },
      permissions: ['audit:read']
    };

    const result = await service.search(auth, { q: '  SESSION_REVOKED  ', page: '2', pageSize: '25' });

    expect(mockRepo.list).toHaveBeenCalledWith(
      expect.objectContaining({
        q: 'SESSION_REVOKED',
        page: 2,
        pageSize: 25
      })
    );
    expect(result).toEqual({ items: [], total: 0, page: 2, pageSize: 25 });
  });
});
