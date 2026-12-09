'use strict';

import { committeeService } from './committee.service.js';
import { committeeReportsService } from './committeeReports.service.js';
import { conflictOfInterestService } from './conflictOfInterest.service.js';
import { membershipService } from './membership.service.js';

export function createCommitteeController({
  committee = committeeService,
  memberships = membershipService,
  conflicts = conflictOfInterestService,
  reports = committeeReportsService,
} = {}) {
  const handle = (operation) => async (req, res, next) => {
    try {
      await operation(req, res);
    } catch (error) {
      next(error);
    }
  };
  return {
    list: handle(async (req, res) => res.json({ memberships: await committee.list(req.auth) })),
    mine: handle(async (req, res) => res.json({ membership: await committee.mine(req.auth) })),
    claimSeat: handle(async (req, res) => res.status(201).json({ membership: await memberships.claimOpenSeat(req.auth) })),
    get: handle(async (req, res) => res.json({ membership: await committee.get(req.auth, req.params.membershipId) })),
    appoint: handle(async (req, res) => res.status(201).json({ membership: await memberships.appoint(req.auth, req.body) })),
    suspend: handle(async (req, res) => res.json({ membership: await memberships.suspend(req.auth, req.params.membershipId, req.body) })),
    reactivate: handle(async (req, res) => res.json({ membership: await memberships.reactivate(req.auth, req.params.membershipId, req.body) })),
    end: handle(async (req, res) => res.json({ membership: await memberships.end(req.auth, req.params.membershipId, req.body) })),
    listConflicts: handle(async (req, res) => res.json({ conflicts: await conflicts.list(req.auth, req.params.applicationId) })),
    declareConflict: handle(async (req, res) => res.status(201).json({ conflict: await conflicts.declare(req.auth, req.params.applicationId, req.body) })),
    resolveConflict: handle(async (req, res) => res.json({ conflict: await conflicts.resolve(req.auth, req.params.conflictId, req.body) })),
    reportsSummary: handle(async (req, res) =>
      res.json({ report: await reports.summary(req.auth, req.query.category) })
    ),
    exportReport: handle(async (req, res) => {
      const { buffer, contentType, filename } = await reports.generate(
        req.auth,
        req.params.reportType,
        req.query.format,
        req.query.category
      );
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    }),
  };
}
export const committeeController = createCommitteeController();
