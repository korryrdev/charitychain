import { requestAuditContext } from '../../middleware/auditContext.js';
import { physicalDeclarationsService } from './physicalDeclarations.service.js';

export function createPhysicalDeclarationsController(service = physicalDeclarationsService) {
  const handle = (operation) => async (req, res, next) => {
    try {
      await operation(req, res);
    } catch (error) {
      next(error);
    }
  };
  return {
    create: handle(async (req, res) => res.status(201).json({ declaration: await service.create(req.auth, req.body) })),
    list: handle(async (req, res) => res.json(await service.list(req.auth, req.query))),
    verify: handle(async (req, res) =>
      res.status(201).json({
        donation: await service.verify(req.auth, req.params.declarationId, req.body, requestAuditContext(req))
      })
    ),
    reject: handle(async (req, res) =>
      res.status(200).json(
        await service.reject(req.auth, req.params.declarationId, req.body, requestAuditContext(req))
      )
    )
  };
}

export const physicalDeclarationsController = createPhysicalDeclarationsController();
