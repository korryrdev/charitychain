import { applicationsService } from './applications.service.js';

export function createApplicationsController(service = applicationsService) {
  const handle = (operation) => async (req, res, next) => {
    try {
      await operation(req, res);
    } catch (error) {
      next(error);
    }
  };
  return {
    goodsCatalog: handle(async (req, res) =>
      res.json({ items: await service.goodsCatalog(req.auth) })
    ),
    create: handle(async (req, res) =>
      res.status(201).json({ application: await service.create(req.auth, req.body) })
    ),
    updateDraft: handle(async (req, res) =>
      res.json({
        application: await service.updateDraft(req.auth, req.params.applicationId, req.body)
      })
    ),
    // Submitted applications go directly to committee checklist review — no automated vetting runs on submit.
    submit: handle(async (req, res) => {
      const application = await service.submit(req.auth, req.params.applicationId);
      res.json({ application });
    }),
    cancel: handle(async (req, res) =>
      res.json({ application: await service.cancel(req.auth, req.params.applicationId) })
    ),
    get: handle(async (req, res) =>
      res.json({ application: await service.get(req.auth, req.params.applicationId) })
    ),
    listMine: handle(async (req, res) => res.json(await service.listMine(req.auth, req.query))),
    listAll: handle(async (req, res) => res.json(await service.listAll(req.auth, req.query))),
    transition: handle(async (req, res) =>
      res.json({
        application: await service.transition(req.auth, req.params.applicationId, req.body)
      })
    )
  };
}

export const applicationsController = createApplicationsController();
