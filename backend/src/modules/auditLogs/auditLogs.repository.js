'use strict';

import { prisma } from '@charitychain/database';

export function createAuditLogsRepository(database = prisma) {
  return {
    async append(build) {
      return database.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(24012026)`;
        const previous = await tx.auditEvent.findFirst({ orderBy: { sequence: 'desc' } });
        return tx.auditEvent.create({ data: build(previous?.eventHash ?? null) });
      });
    },
    list(filters) {
      const andClauses = [];
      if (Array.isArray(filters.entityTypes) && filters.entityTypes.length > 0) {
        andClauses.push({
          OR: filters.entityTypes.map((type) => ({
            entityType: { equals: type, mode: 'insensitive' }
          }))
        });
      }
      if (filters.q) {
        andClauses.push({
          OR: [
            { action: { contains: filters.q, mode: 'insensitive' } },
            { entityType: { contains: filters.q, mode: 'insensitive' } },
            { entityId: { contains: filters.q, mode: 'insensitive' } },
            { reason: { contains: filters.q, mode: 'insensitive' } }
          ]
        });
      }
      const where = {
        ...(filters.actorId ? { actorId: filters.actorId } : {}),
        ...(filters.action ? { action: filters.action } : {}),
        ...(filters.outcome ? { outcome: { equals: filters.outcome, mode: 'insensitive' } } : {}),
        ...(filters.entityType && !(Array.isArray(filters.entityTypes) && filters.entityTypes.length > 0)
          ? { entityType: { equals: filters.entityType, mode: 'insensitive' } }
          : {}),
        ...(filters.entityId ? { entityId: filters.entityId } : {}),
        ...(filters.requestId ? { requestId: filters.requestId } : {}),
        ...(andClauses.length > 0 ? { AND: andClauses } : {}),
        ...(filters.from || filters.to ? { createdAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } } : {})
      };
      return database.$transaction([
        database.auditEvent.findMany({ where, orderBy: { sequence: 'desc' }, skip: (filters.page - 1) * filters.pageSize, take: filters.pageSize }),
        database.auditEvent.count({ where })
      ]);
    },
    async findAnchorsForEvents(events = []) {
      if (!events.length || typeof database?.blockchainAnchor?.findMany !== 'function') {
        return [];
      }
      const subjectKeys = new Set();
      const evidenceIds = new Set();
      for (const event of events) {
        if (event.entityId) {
          subjectKeys.add(event.entityId);
          if (event.entityType) {
            subjectKeys.add(`${event.entityType}:${event.entityId}`);
            subjectKeys.add(`${String(event.entityType).toLowerCase()}:${event.entityId}`);
          }
        }
        const evId = event.after?.evidenceId ?? event.metadata?.evidenceId;
        if (typeof evId === 'string' && evId) {
          evidenceIds.add(evId);
        }
      }
      const orClauses = [];
      if (subjectKeys.size > 0) orClauses.push({ subjectKey: { in: [...subjectKeys] } });
      if (evidenceIds.size > 0) orClauses.push({ evidenceId: { in: [...evidenceIds] } });
      if (!orClauses.length) return [];

      return database.blockchainAnchor.findMany({
        where: { OR: orClauses },
        orderBy: [{ createdAt: 'desc' }],
        select: {
          id: true,
          reference: true,
          evidenceId: true,
          subjectKey: true,
          commitment: true,
          status: true,
          network: true,
          transactionHash: true,
          blockNumber: true,
          confirmations: true,
          lastError: true,
          confirmedAt: true,
          failedAt: true
        }
      });
    },
    all() { return database.auditEvent.findMany({ orderBy: { sequence: 'asc' } }); }
  };
}

export const auditLogsRepository = createAuditLogsRepository();
