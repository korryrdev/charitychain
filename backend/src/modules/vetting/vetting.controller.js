import { vettingService } from './vetting.service.js';
import { vettingPolicyService } from './vettingPolicy.service.js';
export function createVettingController({ service = vettingService, policies = vettingPolicyService } = {}) {
  const handle = (operation) => async (req,res,next) => { try { await operation(req,res); } catch (error) { next(error); } };
  return {
    execute: handle(async (req,res) => res.status(201).json({ run: await service.execute(req.auth, req.params.applicationId) })),
    get: handle(async (req,res) => res.json({ run: await service.get(req.auth, req.params.runId) })),
    activePolicy: handle(async (_req,res) => { const policy = await policies.active(); res.json({ policy: { id: policy.id, version: policy.version, name: policy.name, configuration: policy.configuration, active: policy.active, createdAt: policy.createdAt } }); }),
    listPolicies: handle(async (req,res) => res.json({ policies: await policies.list(req.auth) })),
    createPolicy: handle(async (req,res) => res.status(201).json({ policy: await policies.create(req.auth, req.body) }))
  };
}
export const vettingController = createVettingController();
