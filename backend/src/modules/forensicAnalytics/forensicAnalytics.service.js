'use strict';

import { createHash } from 'node:crypto';
import { AppError } from '../../errors/AppError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { auditIntegrityService } from '../auditLogs/auditIntegrity.service.js';
import { auditLogsRepository } from '../auditLogs/auditLogs.repository.js';
import { auditorService } from '../public/auditor.service.js';
import { assertCanInvestigate, assertCanReadForensics } from './forensicAnalytics.policy.js';
import { forensicRepository } from './forensicAnalytics.repository.js';
import { createInvestigationService } from './investigation.service.js';
import { approvalConflictRule } from './rules/approvalConflict.rule.js';
import { disbursementSpikeRule } from './rules/disbursementSpike.rule.js';
import { duplicateCallbackRule } from './rules/duplicateCallback.rule.js';
import { inventoryVarianceRule } from './rules/inventoryVariance.rule.js';
import { repeatedConfirmationFailureRule } from './rules/repeatedConfirmationFailure.rule.js';
import { unreconciledMoneyRule } from './rules/unreconciledMoney.rule.js';
import { unusualClerkActivityRule } from './rules/unusualClerkActivity.rule.js';

const allRules = [unreconciledMoneyRule, duplicateCallbackRule, repeatedConfirmationFailureRule, inventoryVarianceRule, disbursementSpikeRule, approvalConflictRule, unusualClerkActivityRule];
const fingerprint = (item) => createHash('sha256').update(JSON.stringify({ ruleCode: item.ruleCode, sourceType: item.sourceType, sourceId: item.sourceId, evidence: item.evidence })).digest('hex');
const mapAnchorSnippet = (anchor) => (anchor
  ? {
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
    }
  : null);
const map = (item, anchor = null) => ({ ...item, id: item.id, detectedAt: item.detectedAt, lastSeenAt: item.lastSeenAt, investigation: item.investigation ?? null, ...(anchor ? { blockchainAnchor: mapAnchorSnippet(anchor) } : {}) });
function notFound() { return new AppError({ message: 'Forensic anomaly not found.', code: ERROR_CODES.RESOURCE_NOT_FOUND, statusCode: 404 }); }

export function createForensicAnalyticsService({
  repository = forensicRepository,
  rules = allRules,
  investigation = createInvestigationService(repository),
  auditor = null,
  auditRepo = null,
  auditIntegrity = null
} = {}) {
  async function attachAnchors(items) {
    if (!items.length || typeof repository.findAnchorsForAnomalies !== 'function') {
      return items.map((item) => map(item));
    }
    try {
      const anchors = await repository.findAnchorsForAnomalies(items);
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
      return items.map((item) => {
        const match =
          (item.evidence?.evidenceId ? byEvidence.get(item.evidence.evidenceId) : null) ||
          (item.sourceType && item.sourceId ? bySubject.get(`${item.sourceType}:${item.sourceId}`) : null) ||
          (item.sourceId ? bySubject.get(item.sourceId) : null) ||
          null;
        return map(item, match);
      });
    } catch {
      return items.map((item) => map(item));
    }
  }

  return {
    async scan(auth, now = new Date()) {
      assertCanInvestigate(auth);
      const data = await repository.scanData(now);
      const candidates = rules.flatMap((rule) => rule(data));
      const anomalies = await Promise.all(candidates.map((item) => repository.upsert({ ...item, fingerprint: fingerprint(item) })));
      return { scannedAt: now, detected: anomalies.length, anomalies: anomalies.map((item) => map(item)) };
    },
    async list(auth, query = {}) {
      assertCanReadForensics(auth);
      const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
      const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.pageSize, 10) || 25));
      const [items, total] = await repository.list({ ...query, page, pageSize });
      return { items: await attachAnchors(items), total, page, pageSize };
    },
    async liveStatus(auth) {
      assertCanReadForensics(auth);
      const checkedAt = new Date().toISOString();
      const resolvedAuditor = auditor ?? auditorService;
      const resolvedAuditRepo = auditRepo ?? auditLogsRepository;
      const resolvedAuditIntegrity = auditIntegrity ?? auditIntegrityService;
      const [blockchain, integrity] = await Promise.all([
        typeof resolvedAuditor?.getBlockchainStatus === 'function'
          ? resolvedAuditor.getBlockchainStatus().catch((err) => ({
              enabled: false,
              network: 'unknown',
              checkedAt,
              error: err?.message || 'Unable to load blockchain status.',
              discrepancies: []
            }))
          : Promise.resolve(null),
        typeof resolvedAuditRepo?.all === 'function' && typeof resolvedAuditIntegrity?.verify === 'function'
          ? resolvedAuditRepo
              .all()
              .then((events) => resolvedAuditIntegrity.verify(events))
              .catch((err) => ({ valid: false, error: err?.message || 'Unable to verify audit hash chain.' }))
          : Promise.resolve(null)
      ]);

      const discrepancies = [...(blockchain?.discrepancies ?? [])];
      if (integrity && integrity.valid === false) {
        discrepancies.unshift({
          id: `audit-chain-broken-${integrity.failedSequence ?? 'head'}`,
          code: 'LOCAL_AUDIT_CHAIN_BROKEN',
          severity: 'CRITICAL',
          source: 'LEDGER',
          title: 'Local tamper-evident audit hash chain mismatch',
          summary: integrity.failedSequence
            ? `Hash chain verification failed at audit event sequence #${integrity.failedSequence}.`
            : integrity.error || 'Audit hash chain failed cryptographic verification.',
          detectedAt: checkedAt
        });
      }

      return {
        checkedAt,
        blockchain,
        auditIntegrity: integrity,
        discrepancies
      };
    },
    async get(auth, id) {
      assertCanReadForensics(auth);
      const anomaly = await repository.find(id);
      if (!anomaly) throw notFound();
      const [enriched] = await attachAnchors([anomaly]);
      return enriched;
    },
    async openInvestigation(auth, id) { assertCanInvestigate(auth); const anomaly = await repository.find(id); if (!anomaly) throw notFound(); await investigation.open(anomaly, auth.user.id); return map(await repository.find(id)); },
    async updateInvestigation(auth, id, input) { assertCanInvestigate(auth); const anomaly = await repository.find(id); if (!anomaly) throw notFound(); return map(await investigation.update(anomaly, input)); }
  };
}
export const forensicAnalyticsService = createForensicAnalyticsService();
