'use strict';

import { auditEventBuilder } from './auditEventBuilder.js';
import { auditIntegrityService } from './auditIntegrity.service.js';
import { assertCanReadAudit, assertCanWriteAudit } from './auditLogs.policy.js';
import { auditLogsRepository } from './auditLogs.repository.js';

function mapAnchor(anchor) {
  if (!anchor) return null;
  return {
    id: anchor.id,
    reference: anchor.reference,
    status: anchor.status,
    network: anchor.network,
    commitment: anchor.commitment,
    transactionHash: anchor.transactionHash ?? null,
    blockNumber: anchor.blockNumber != null ? anchor.blockNumber.toString() : null,
    confirmations: anchor.confirmations ?? 0,
    lastError: anchor.lastError ?? null,
    confirmedAt: anchor.confirmedAt ?? null,
    failedAt: anchor.failedAt ?? null
  };
}

function map(event, anchor = null) {
  return {
    ...event,
    sequence: event.sequence.toString(),
    ...(anchor ? { blockchainAnchor: mapAnchor(anchor) } : {})
  };
}

function parseEntityTypes(input) {
  if (!input) return undefined;
  const raw = Array.isArray(input) ? input.join(',') : String(input);
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : undefined;
}

function filters(input = {}) {
  const page = Math.max(1, Number.parseInt(input.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(input.pageSize, 10) || 25));
  const parseDate = (value) => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value) : undefined;
  const q = typeof input.q === 'string' && input.q.trim() ? input.q.trim() : undefined;
  const outcome = typeof input.outcome === 'string' && input.outcome.trim() ? input.outcome.trim() : undefined;
  const entityTypes = parseEntityTypes(input.entityTypes);
  return { actorId: input.actorId, action: input.action, outcome, entityType: input.entityType, entityTypes, entityId: input.entityId, requestId: input.requestId, q, from: parseDate(input.from), to: parseDate(input.to), page, pageSize };
}

export function createAuditLogsService({ repository = auditLogsRepository, builder = auditEventBuilder, integrity = auditIntegrityService } = {}) {
  const record = async (input) => repository.append((previousHash) => builder.build(input, previousHash));
  async function attachAnchors(events) {
    if (!events.length || typeof repository.findAnchorsForEvents !== 'function') {
      return events.map((event) => map(event));
    }
    try {
      const anchors = await repository.findAnchorsForEvents(events);
      const bySubject = new Map();
      const byEvidence = new Map();
      for (const anchor of anchors) {
        if (anchor.subjectKey && !bySubject.has(anchor.subjectKey)) {
          bySubject.set(anchor.subjectKey, anchor);
        }
        if (anchor.evidenceId && !byEvidence.has(anchor.evidenceId)) {
          byEvidence.set(anchor.evidenceId, anchor);
        }
      }
      return events.map((event) => {
        const evId = event.after?.evidenceId ?? event.metadata?.evidenceId;
        const match =
          (evId ? byEvidence.get(evId) : null) ||
          (event.entityType && event.entityId ? bySubject.get(`${event.entityType}:${event.entityId}`) : null) ||
          (event.entityType && event.entityId ? bySubject.get(`${String(event.entityType).toLowerCase()}:${event.entityId}`) : null) ||
          (event.entityId ? bySubject.get(event.entityId) : null) ||
          null;
        return map(event, match);
      });
    } catch {
      return events.map((event) => map(event));
    }
  }
  return {
    async record(auth, input) { assertCanWriteAudit(auth); return map(await record({ ...input, actorId: input.actorId ?? auth.user.id })); },
    async recordFromContext(context, input) { return map(await record({ ...context, ...input, actorId: input.actorId ?? context.actorId ?? null })); },
    async search(auth, input) { assertCanReadAudit(auth); const criteria = filters(input); const [items, total] = await repository.list(criteria); return { items: await attachAnchors(items), total, page: criteria.page, pageSize: criteria.pageSize }; },
    async export(auth, input) { const result = await this.search(auth, { ...input, page: 1, pageSize: 100 }); return { generatedAt: new Date(), filters: filters(input), events: result.items }; },
    async verify(auth) { assertCanReadAudit(auth); return integrity.verify(await repository.all()); }
  };
}

export const auditLogsService = createAuditLogsService();
