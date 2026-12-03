import express from 'express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@charitychain/database';
import { PERMISSIONS } from '../../src/constants/permissions.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createAlertsRouter } from '../../src/modules/alerts/alerts.routes.js';
import { AlertsService, DEFAULT_FORENSIC_RULES } from '../../src/modules/alerts/alerts.service.js';
import { createAuditorService } from '../../src/modules/public/auditor.service.js';
import { createPublicEndpointsRouter } from '../../src/modules/public/public.routes.js';
import { ReportsService } from '../../src/modules/reports/reports.service.js';
import { renderQuarterlyReportPdf } from '../../src/modules/reports/reportPdf.service.js';

const cleanupIds = {
  caseIds: [],
  subgroupIds: [],
  depositIds: [],
  semesterIds: [],
  reportIds: [],
  alertRuleIds: [],
};

afterAll(async () => {
  if (cleanupIds.caseIds.length) {
    await prisma.forensicAlert.deleteMany({
      where: { entityId: { in: cleanupIds.caseIds } },
    });
    await prisma.caseApproval.deleteMany({ where: { caseId: { in: cleanupIds.caseIds } } });
    await prisma.caseEvent.deleteMany({ where: { caseId: { in: cleanupIds.caseIds } } });
    await prisma.malkiaCase.deleteMany({ where: { id: { in: cleanupIds.caseIds } } });
  }
  if (cleanupIds.subgroupIds.length) {
    await prisma.subgroup.deleteMany({ where: { id: { in: cleanupIds.subgroupIds } } });
  }
  if (cleanupIds.depositIds.length) {
    await prisma.forensicAlert.deleteMany({
      where: { entityId: { in: cleanupIds.depositIds } },
    });
    await prisma.bankDeposit.deleteMany({ where: { id: { in: cleanupIds.depositIds } } });
  }
  if (cleanupIds.reportIds.length) {
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: { in: cleanupIds.reportIds } } });
    await prisma.periodReport.deleteMany({ where: { id: { in: cleanupIds.reportIds } } });
  }
  if (cleanupIds.semesterIds.length) {
    await prisma.academicSemester.deleteMany({ where: { id: { in: cleanupIds.semesterIds } } });
  }
});

describe('Priorities 3–5: Blockchain status, R01–R17 forensics, and Semester Quarterly Meetings', () => {
  it('Priority 3: exposes live blockchain, Chainlink FX, and IntegrityMonitor status safely', async () => {
    const mockPeriodAnchor = {
      methods: {
        isDayAnchored: vi.fn((day) => ({ call: vi.fn().mockResolvedValue(day < 99999999) })),
        dailyRoot: vi.fn(() => ({ call: vi.fn().mockResolvedValue(`0x${'ab'.repeat(32)}`) })),
      },
    };
    const mockMonitor = {
      methods: {
        dailyAlertRaised: vi.fn(() => ({ call: vi.fn().mockResolvedValue(false) })),
      },
    };

    const auditor = createAuditorService({
      blockchain: {
        enabled: true,
        network: 'localhost',
        rpcUrl: 'http://127.0.0.1:8545',
        contracts: {
          periodAnchor: '0x4444444444444444444444444444444444444444',
          integrityMonitor: '0x6666666666666666666666666666666666666666',
        },
      },
      fxFeed: {
        listQuotes: vi.fn().mockResolvedValue({
          baseCurrency: 'KES',
          source: 'CHAINLINK_FEED',
          rates: { KES: 1, USD: 129.5, EUR: 139.86, GBP: 164.47 },
        }),
      },
      web3Factory: () => ({}),
      periodAnchorFactory: () => mockPeriodAnchor,
      integrityMonitorFactory: () => mockMonitor,
    });

    const app = express();
    app.use('/public', createPublicEndpointsRouter({ auditor }));
    app.use(errorHandler);

    const res = await request(app).get('/public/blockchain/status');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      enabled: true,
      network: 'localhost',
      fx: { source: 'CHAINLINK_FEED', rates: { USD: 129.5 } },
      onChain: {
        reachable: true,
        todayAnchored: true,
        yesterdayAnchored: true,
        yesterdayAlertRaised: false,
        yesterdayOnChainRoot: `0x${'ab'.repeat(32)}`,
      },
    });
  });

  it('Priority 4: declares R01–R17 rules, triggers missing R02/R03/R05/R07 checks, and exposes unified /alerts/summary', async () => {
    expect(DEFAULT_FORENSIC_RULES.map((r) => r.id)).toEqual(
      expect.arrayContaining(['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08', 'R14', 'R16', 'R17'])
    );

    const suffix = Date.now().toString();
    const sameActorId = randomUUID();
    const sg = await prisma.subgroup.create({
      data: { code: `SG-FOR-${suffix}`, name: 'Forensic Scan Test Subgroup' },
    });
    cleanupIds.subgroupIds.push(sg.id);

    // Trigger R02 (disbursed > approved) & R03 (maker === approver) & R05 (AUTHORIZED without 2 signers)
    const badCase = await prisma.malkiaCase.create({
      data: {
        caseNumber: `C-FOR-${suffix}`,
        subGroupId: sg.id,
        studentIdentifierHash: `0x${'11'.repeat(32)}`,
        needCategory: 'FEES',
        requestedAmountMinor: 10000n,
        approvedAmountMinor: 10000n,
        disbursedAmountMinor: 15000n,
        state: 'AUTHORIZED',
        justification: 'Forensic anomaly trigger case.',
        createdByUserId: sameActorId,
      },
    });
    cleanupIds.caseIds.push(badCase.id);

    await prisma.caseApproval.create({
      data: {
        caseId: badCase.id,
        approverUserId: sameActorId,
        decision: 'APPROVED',
        amountMinor: 10000n,
      },
    });

    // Trigger R07 (stale unmatched bank deposit > 7 days)
    const staleDeposit = await prisma.bankDeposit.create({
      data: {
        depositReference: `BNK-STALE-${suffix}`,
        donorRef: `0x${'22'.repeat(32)}`,
        amountMinor: 50000n,
        currency: 'KES',
        status: 'PENDING_VERIFICATION',
        enteredByUserId: sameActorId,
        createdAt: new Date(Date.now() - 10 * 24 * 60 * 60_000),
      },
    });
    cleanupIds.depositIds.push(staleDeposit.id);

    const alertsService = new AlertsService();
    const scanResult = await alertsService.runPhase1Rules();
    const triggeredIds = scanResult.alerts.map((a) => a.ruleId);

    expect(triggeredIds).toEqual(expect.arrayContaining(['R02', 'R03', 'R05', 'R07']));

    const summary = await alertsService.getSummary();
    expect(summary.rulesCount).toBeGreaterThanOrEqual(11);
    expect(summary.alerts.open).toBeGreaterThanOrEqual(4);

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.auth = {
        user: { id: randomUUID() },
        permissions: [PERMISSIONS.ALERT_READ, PERMISSIONS.ALERT_RESOLVE],
      };
      next();
    });
    app.use('/alerts', createAlertsRouter(alertsService));
    app.use(errorHandler);

    const summaryRes = await request(app).get('/alerts/summary');
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.rulesCount).toBeGreaterThanOrEqual(11);
  });

  it('Priority 5: embeds AcademicSemester and Quarterly Meeting metadata into PeriodReport & PDF', async () => {
    const suffix = Date.now().toString();
    const semester = await prisma.academicSemester.create({
      data: {
        code: `SEM-P5-${suffix}`,
        name: 'Semester 1 (2098/2099)',
        academicYear: '2098/2099',
        startsAt: new Date('2098-09-01T00:00:00Z'),
        endsAt: new Date('2098-12-20T23:59:59Z'),
        feeDueAt: new Date('2098-10-01T00:00:00Z'),
        active: false,
      },
    });
    cleanupIds.semesterIds.push(semester.id);

    const reportsService = new ReportsService();
    const semesters = await reportsService.listSemesters();
    expect(semesters.some((s) => s.id === semester.id)).toBe(true);

    const report = await reportsService.generateQuarterlyReport({
      year: 2098,
      quarter: 4,
      semesterId: semester.id,
      meetingTitle: 'Malkia Q4 Membership Assembly',
      presentationNotes: 'Presented fee and pharmacy disbursements to members.',
    });
    cleanupIds.reportIds.push(report.id);

    expect(report.canonicalJson).toMatchObject({
      academicYear: '2098/2099',
      semester: {
        id: semester.id,
        code: `SEM-P5-${suffix}`,
        name: 'Semester 1 (2098/2099)',
      },
      meeting: {
        title: 'Malkia Q4 Membership Assembly',
        presentationNotes: 'Presented fee and pharmacy disbursements to members.',
      },
    });

    const pdf = renderQuarterlyReportPdf(report).toString('utf8');
    expect(pdf).toContain('Semester 1 \\(2098/2099\\)');
    expect(pdf).toContain('Malkia Q4 Membership Assembly');
  });
});
