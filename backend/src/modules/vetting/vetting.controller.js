import { requestAuditContext } from '../../middleware/auditContext.js';
import { auditLogsService } from '../auditLogs/auditLogs.service.js';
import { eligibilityCriteriaService } from './eligibilityCriteria.service.js';
import { vettingService } from './vetting.service.js';
import { vettingPolicyService } from './vettingPolicy.service.js';

export function createVettingController({
  service = vettingService,
  policies = vettingPolicyService,
  criteria = eligibilityCriteriaService,
  auditLogs = auditLogsService,
} = {}) {
  const handle = (operation) => async (req, res, next) => {
    try {
      await operation(req, res);
    } catch (error) {
      next(error);
    }
  };
  return {
    execute: handle(async (req, res) =>
      res.status(201).json({ run: await service.execute(req.auth, req.params.applicationId) })
    ),
    get: handle(async (req, res) => res.json({ run: await service.get(req.auth, req.params.runId) })),
    activePolicy: handle(async (_req, res) => {
      const policy = await policies.active();
      res.json({
        policy: {
          id: policy.id,
          version: policy.version,
          name: policy.name,
          configuration: policy.configuration,
          active: policy.active,
          createdAt: policy.createdAt,
        },
      });
    }),
    listPolicies: handle(async (req, res) => res.json({ policies: await policies.list(req.auth) })),
    createPolicy: handle(async (req, res) =>
      res.status(201).json({ policy: await policies.create(req.auth, req.body) })
    ),
    listCriteria: handle(async (req, res) =>
      res.json({
        criteria: await criteria.listCriteria(req.auth, {
          activeOnly: Boolean(req.query.activeOnly),
        }),
      })
    ),
    createCriterion: handle(async (req, res) => {
      const criterion = await criteria.createCriterion(req.auth, req.body);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'ELIGIBILITY_CRITERION_CREATED',
        entityType: 'ELIGIBILITY_CRITERION',
        entityId: criterion.id,
        after: {
          title: criterion.title,
          category: criterion.category,
          threshold: criterion.threshold,
          required: criterion.required,
          active: criterion.active,
        },
        reason: 'Administrator added a student funding eligibility criterion',
      });
      res.status(201).json({ criterion });
    }),
    updateCriterion: handle(async (req, res) => {
      const criterion = await criteria.updateCriterion(req.auth, req.params.criterionId, req.body);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'ELIGIBILITY_CRITERION_UPDATED',
        entityType: 'ELIGIBILITY_CRITERION',
        entityId: criterion.id,
        after: {
          title: criterion.title,
          category: criterion.category,
          threshold: criterion.threshold,
          required: criterion.required,
          active: criterion.active,
        },
        reason: 'Administrator updated a student funding eligibility criterion',
      });
      res.json({ criterion });
    }),
    deleteCriterion: handle(async (req, res) => {
      const result = await criteria.deleteCriterion(req.auth, req.params.criterionId);
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'ELIGIBILITY_CRITERION_DELETED',
        entityType: 'ELIGIBILITY_CRITERION',
        entityId: req.params.criterionId,
        after: { deleted: true },
        reason: 'Administrator removed an unused student funding eligibility criterion',
      });
      res.json(result);
    }),
    getChecklist: handle(async (req, res) =>
      res.json({ checklist: await criteria.getApplicationChecklist(req.auth, req.params.applicationId) })
    ),
    getStudentEvidence: handle(async (req, res) =>
      res.json({ evidence: await criteria.getApplicationStudentEvidence(req.auth, req.params.applicationId) })
    ),
    saveChecklist: handle(async (req, res) => {
      const checklist = await criteria.saveApplicationChecklist(
        req.auth,
        req.params.applicationId,
        req.body.checks
      );
      await auditLogs.recordFromContext(requestAuditContext(req), {
        action: 'APPLICATION_ELIGIBILITY_CHECKLIST_UPDATED',
        entityType: 'ASSISTANCE_APPLICATION',
        entityId: req.params.applicationId,
        after: checklist.summary,
        reason: 'Committee reviewer updated student eligibility criteria checklist',
      });
      res.json({ checklist });
    }),
  };
}

export const vettingController = createVettingController();
