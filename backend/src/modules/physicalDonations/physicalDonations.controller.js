import { requestAuditContext } from '../../middleware/auditContext.js';
import { auditLogsService } from '../auditLogs/auditLogs.service.js';
import { physicalCashDepositService } from './physicalCashDeposit.service.js';
import { physicalDonationInspectionService } from './physicalDonationInspection.service.js';
import { physicalDonationsService } from './physicalDonations.service.js';
export function createPhysicalDonationsController({ service = physicalDonationsService, inspection = physicalDonationInspectionService, cash = physicalCashDepositService, auditLogs = auditLogsService } = {}) { const handle = (operation) => async (req,res,next) => { try { await operation(req,res); } catch (error) { next(error); } }; return {
  create: handle(async (req,res) => res.status(201).json({ donation: await service.create(req.auth, req.body) })),
  submit: handle(async (req,res) => {
    const donation = await service.submit(req.auth, req.params.donationId);
    await auditLogs.recordFromContext(requestAuditContext(req), {
      action: 'PHYSICAL_DONATION_SUBMITTED',
      entityType: 'PHYSICAL_DONATION',
      entityId: donation.id,
      after: { kind: donation.kind, status: donation.status },
      reason: 'Clerk submitted physical receipt for donor confirmation'
    });
    res.json({ donation });
  }),
  get: handle(async (req,res) => res.json({ donation: await service.get(req.auth, req.params.donationId) })),
  list: handle(async (req,res) => res.json(await service.list(req.auth, req.query))),
  inspect: handle(async (req,res) => {
    const donation = await inspection.inspect(req.auth, req.params.donationId, req.body);
    await auditLogs.recordFromContext(requestAuditContext(req), {
      action: 'PHYSICAL_DONATION_INSPECTED',
      entityType: 'PHYSICAL_DONATION',
      entityId: donation.id,
      after: { decision: req.body.decision, status: donation.status },
      reason: req.body.notes || 'Independent physical goods inspection recorded'
    });
    res.json({ donation });
  }),
  recordCashDeposit: handle(async (req,res) => {
    const deposit = await cash.record(req.params.donationId, req.body);
    await auditLogs.recordFromContext(requestAuditContext(req), {
      action: 'PHYSICAL_CASH_DEPOSIT_RECORDED',
      entityType: 'PHYSICAL_CASH_DEPOSIT',
      entityId: deposit.id,
      after: { physicalDonationId: req.params.donationId, depositReference: req.body.depositReference, amount: req.body.amount },
      reason: 'Bank deposit reference logged for physical cash donation'
    });
    res.status(201).json({ deposit });
  }),
  matchCashDeposit: handle(async (req,res) => {
    const deposit = await cash.match(req.body.depositReference);
    await auditLogs.recordFromContext(requestAuditContext(req), {
      action: 'PHYSICAL_CASH_DEPOSIT_MATCHED',
      entityType: 'PHYSICAL_CASH_DEPOSIT',
      entityId: deposit.id,
      after: { depositReference: deposit.depositReference, status: deposit.status },
      reason: 'Physical cash bank deposit matched and queued for ledger anchoring'
    });
    res.json({ deposit });
  })
}; }
export const physicalDonationsController = createPhysicalDonationsController();
