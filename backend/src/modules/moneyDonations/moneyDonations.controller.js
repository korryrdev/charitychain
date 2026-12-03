import { requestAuditContext } from '../../middleware/auditContext.js';
import {
  renderDonationReceiptPdf,
  renderDonorStatementPdf
} from './donorDocumentsPdf.service.js';
import { moneyDonationsService } from './moneyDonations.service.js';

export function createMoneyDonationsController(service = moneyDonationsService) {
  const handle = (operation) => async (request, response, next) => {
    try {
      await operation(request, response);
    } catch (error) {
      next(error);
    }
  };
  return {
    create: handle(async (req, res) =>
      res
        .status(201)
        .json(await service.create(req.auth, req.body, req.get('idempotency-key')))
    ),
    get: handle(async (req, res) =>
      res.json({ donation: await service.get(req.auth, req.params.donationId) })
    ),
    receiptDocument: handle(async (req, res) => {
      const receipt = await service.receiptDocument(req.auth, req.params.donationId);
      if (req.query?.format === 'pdf') {
        const pdf = renderDonationReceiptPdf(receipt);
        const safeReceipt = String(receipt.receiptNumber || 'receipt').replace(/[^A-Za-z0-9_-]/g, '');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeReceipt}.pdf"`);
        return res.status(200).send(pdf);
      }
      return res.json({ receipt });
    }),
    statementDocument: handle(async (req, res) => {
      const statement = await service.statementDocument(req.auth, req.query);
      if (req.query?.format === 'json') {
        return res.json(statement);
      }
      const pdf = renderDonorStatementPdf(statement);
      const dateTag = new Date(statement.generatedAt).toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="charitychain-donor-statement-${dateTag}.pdf"`
      );
      return res.status(200).send(pdf);
    }),
    verifyReceipt: handle(async (req, res) =>
      res.json({ verification: await service.verifyReceipt(req.auth, req.params.donationId) })
    ),
    listMine: handle(async (req, res) => res.json(await service.listMine(req.auth, req.query))),
    reissueVerificationSecret: handle(async (req, res) => {
      const result = await service.reissueVerificationSecret(
        req.auth,
        req.params.donationId,
        requestAuditContext(req)
      );
      // A reveal-once credential: keep it out of browser, proxy and CDN caches.
      res.set('Cache-Control', 'no-store');
      res.set('Pragma', 'no-cache');
      res.json(result);
    }),
    track: handle(async (req, res) =>
      res.json({ donation: await service.track(req.body.trackingId, req.body.verificationSecret) })
    )
  };
}

export const moneyDonationsController = createMoneyDonationsController();
