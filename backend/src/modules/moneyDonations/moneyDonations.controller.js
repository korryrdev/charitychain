import { requestAuditContext } from '../../middleware/auditContext.js';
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
    receiptDocument: handle(async (req, res) =>
      res.json({ receipt: await service.receiptDocument(req.auth, req.params.donationId) })
    ),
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
