import { administrationService } from './administration.service.js';
export const administrationController = {
  overview: async (_req,res,next) => { try { res.json({ overview: await administrationService.overview() }); } catch (error) { next(error); } },
  activity: async (_req,res,next) => { try { res.json({ activity: await administrationService.activityLedger() }); } catch (error) { next(error); } },
  integrations: async (_req,res,next) => { try { res.json(await administrationService.integrationsHealth()); } catch (error) { next(error); } },
  downloadReport: async (req, res, next) => {
    try {
      const format = req.query.format ?? 'pdf';
      const exported = await administrationService.exportReport(req.params.reportType, format);
      res.setHeader('Content-Type', exported.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
      res.status(200).send(exported.buffer);
    } catch (error) {
      next(error);
    }
  },
};
