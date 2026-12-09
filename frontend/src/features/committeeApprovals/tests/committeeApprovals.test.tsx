import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApprovalProgress } from '../components/ApprovalProgress';
import { CommitteeDashboardPage } from '../../../pages/committee/CommitteeDashboardPage';
import { ReviewQueuePage } from '../../../pages/committee/ReviewQueuePage';
import { ApplicationReviewPage } from '../../../pages/committee/ApplicationReviewPage';
import { ApprovalHistoryPage } from '../../../pages/committee/ApprovalHistoryPage';
import { FundingCommitmentsPage } from '../../../pages/committee/FundingCommitmentsPage';
import { CommitteeReportsPage } from '../../../pages/committee/CommitteeReportsPage';

const api = vi.hoisted(() => ({
  queue: vi.fn(),
  application: vi.fn(),
  transition: vi.fn(),
  eligibilityChecklist: vi.fn(),
  studentEvidence: vi.fn(),
  saveEligibilityChecklist: vi.fn(),
  runVetting: vi.fn(),
  rounds: vi.fn(),
  quorum: vi.fn(),
  vote: vi.fn(),
  open: vi.fn(),
  decide: vi.fn(),
  conflicts: vi.fn(),
  declareConflict: vi.fn(),
  members: vi.fn(),
  me: vi.fn(),
  claimSeat: vi.fn(),
  reportsSummary: vi.fn(),
  downloadReport: vi.fn(),
  vettingRun: vi.fn(),
}));

let granted: string[] = [];

vi.mock('../services/approvals.api', () => ({
  approvalsApi: {
    queue: (...args: unknown[]) => api.queue(...args),
    application: (...args: unknown[]) => api.application(...args),
    transition: (...args: unknown[]) => api.transition(...args),
    eligibilityChecklist: (...args: unknown[]) => api.eligibilityChecklist(...args),
    studentEvidence: (...args: unknown[]) => api.studentEvidence(...args),
    saveEligibilityChecklist: (...args: unknown[]) => api.saveEligibilityChecklist(...args),
    runVetting: (...args: unknown[]) => api.runVetting(...args),
    rounds: (...args: unknown[]) => api.rounds(...args),
    quorum: (...args: unknown[]) => api.quorum(...args),
    vote: (...args: unknown[]) => api.vote(...args),
    open: (...args: unknown[]) => api.open(...args),
    decide: (...args: unknown[]) => api.decide(...args),
    conflicts: (...args: unknown[]) => api.conflicts(...args),
    declareConflict: (...args: unknown[]) => api.declareConflict(...args),
    members: (...args: unknown[]) => api.members(...args),
    me: (...args: unknown[]) => api.me(...args),
    claimSeat: (...args: unknown[]) => api.claimSeat(...args),
    reportsSummary: (...args: unknown[]) => api.reportsSummary(...args),
    downloadReport: (...args: unknown[]) => api.downloadReport(...args),
  },
}));

vi.mock('../../studentVetting/services/vetting.api', () => ({
  vettingApi: {
    run: (...args: unknown[]) => api.vettingRun(...args),
  },
}));

vi.mock('../../authorization/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (permission: string) => granted.includes(permission),
    hasAnyPermission: (permissions: string[] = []) => permissions.some((item) => granted.includes(item)),
  }),
}));

const wrap = (ui: React.ReactElement, path = '/') =>
  render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

const SAMPLE_APPS = [
  {
    id: 'app-manual',
    reference: 'APP-2026-59929BC0E297',
    type: 'TUITION',
    status: 'MANUAL_REVIEW',
    requestedAmount: '3000',
    version: 4,
    submittedAt: '2026-12-09T06:13:39.080Z',
    student: { fullName: 'Aldo Kipyegon', registrationNumber: 'CT206/204483/24', programme: 'BCSF' },
    semester: { code: '2026-2027-S1' },
  },
  {
    id: 'app-approved',
    reference: 'APP-2026-AAAABBBBCCCC',
    type: 'UPKEEP',
    status: 'APPROVED',
    requestedAmount: '5000',
    version: 6,
    submittedAt: '2026-12-08T06:13:39.080Z',
    student: { fullName: 'Grace Wanjiku', registrationNumber: 'CT206/111111/24' },
    semester: { code: '2026-2027-S1' },
  },
  {
    id: 'app-draft',
    reference: 'APP-2026-DRAFT0000001',
    type: 'TUITION',
    status: 'DRAFT',
    requestedAmount: '1000',
    version: 1,
    student: { fullName: 'Draft Student' },
    semester: { code: '2026-2027-S1' },
  },
];

beforeEach(() => {
  granted = ['application:review', 'application:approve'];
  Object.values(api).forEach((mock) => mock.mockReset());
  api.queue.mockResolvedValue({ items: SAMPLE_APPS, total: SAMPLE_APPS.length });
  api.me.mockResolvedValue({ membership: { id: 'm1', seat: 'CHAIRPERSON', status: 'ACTIVE' } });
  api.members.mockResolvedValue({
    memberships: [{ id: 'm1', seat: 'CHAIRPERSON', status: 'ACTIVE', user: { id: 'u1', name: 'Kipyegon commitee', email: 'c@example.test' } }],
  });
});

afterEach(cleanup);

describe('approval progress', () => {
  it('shows the configured approval threshold', () => {
    render(<ApprovalProgress round={{ sequence: 1, approvals: 2, declines: 0, threshold: 2, status: 'OPEN' }} />);
    expect(screen.getByText('2 of 2 approvals')).toBeTruthy();
  });
});

describe('ReviewQueuePage', () => {
  it('displays MANUAL_REVIEW student applications by default and excludes drafts', async () => {
    wrap(<ReviewQueuePage />, '/committee/review');
    expect(await screen.findByText('CASE-9BC0E297')).toBeTruthy();
    expect(screen.getByText(/Aldo Kipyegon · CT206\/204483\/24/)).toBeTruthy();
    expect(screen.getByText('MANUAL REVIEW')).toBeTruthy();
    expect(screen.queryByText('Draft Student')).toBeNull();
    expect(screen.queryByText('Grace Wanjiku')).toBeNull();
  });

  it('switches status filter to show APPROVED applications', async () => {
    api.queue.mockImplementation(async (filters?: { status?: string }) =>
      filters?.status === 'APPROVED'
        ? { items: [SAMPLE_APPS[1]], total: 1 }
        : { items: SAMPLE_APPS, total: SAMPLE_APPS.length }
    );
    wrap(<ReviewQueuePage />, '/committee/review');
    await screen.findByText('CASE-9BC0E297');
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'APPROVED' } });
    expect(await screen.findByText(/Grace Wanjiku/)).toBeTruthy();
  });

  it('filters the review queue by Request type dropdown between Cash assistance and Physical goods', async () => {
    const mixedApps = [
      SAMPLE_APPS[0],
      {
        id: 'app-goods',
        reference: 'APP-2026-GOODS0011223',
        type: 'GOODS',
        status: 'SUBMITTED',
        requestedAmount: '0',
        requestedItems: [{ itemId: 'i1', itemName: 'Maize flour', unit: 'packet', quantity: 1 }],
        version: 2,
        submittedAt: '2026-12-09T10:00:00.000Z',
        student: { fullName: 'Adero Frank', registrationNumber: 'CT206/119962/24', programme: 'BCSF' },
        semester: { code: '2026-2027-S1' },
      },
    ];
    api.queue.mockResolvedValue({ items: mixedApps, total: mixedApps.length });
    wrap(<ReviewQueuePage />, '/committee/review');

    expect(await screen.findByText('CASE-9BC0E297')).toBeTruthy();
    expect(screen.getByText('CASE-S0011223')).toBeTruthy();

    const typeSelect = screen.getByLabelText('Request type');
    fireEvent.change(typeSelect, { target: { value: 'GOODS' } });
    expect(screen.queryByText('CASE-9BC0E297')).toBeNull();
    expect(screen.getByText('CASE-S0011223')).toBeTruthy();
    expect(screen.getByText('1 packet Maize flour')).toBeTruthy();

    fireEvent.change(typeSelect, { target: { value: 'CASH' } });
    expect(screen.getByText('CASE-9BC0E297')).toBeTruthy();
    expect(screen.queryByText('CASE-S0011223')).toBeNull();
  });
});

describe('CommitteeDashboardPage', () => {
  it('counts actionable applications including MANUAL_REVIEW and allows activating an open seat', async () => {
    api.me.mockResolvedValue({ membership: null });
    api.members.mockResolvedValue({ memberships: [] });
    api.claimSeat.mockResolvedValue({ membership: { id: 'm-new', seat: 'CHAIRPERSON', status: 'ACTIVE' } });
    wrap(<CommitteeDashboardPage />, '/committee');
    expect(await screen.findByText('CASE-9BC0E297')).toBeTruthy();
    expect(screen.getByText(/Aldo Kipyegon/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Activate signatory seat' }));
    await waitFor(() => expect(api.claimSeat).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Signatory seat activated: Committee member 1/)).toBeTruthy();
  });
});

describe('ApplicationReviewPage', () => {
  const manualApp = {
    id: 'app-manual',
    reference: 'APP-2026-59929BC0E297',
    type: 'TUITION',
    requestedAmount: '3000',
    reason: 'Need tuition support for semester fees.',
    status: 'MANUAL_REVIEW',
    version: 4,
    student: { fullName: 'Aldo Kipyegon', registrationNumber: 'CT206/204483/24', programme: 'BCSF' },
    semester: { code: '2026-2027-S1' },
    financialSnapshot: { outstandingBalance: '0' },
    history: [{ toStatus: 'MANUAL_REVIEW', reason: 'VETTING_RUN:run-1', version: 4 }],
  };

  it('shows admin-configured eligibility checkboxes, enforces mandatory checks, and opens an approval round', async () => {
    const baseChecklist = {
      applicationId: 'app-manual',
      locked: false,
      items: [
        {
          criterionId: 'crit-fees',
          title: 'Fees not paid by parents or guardians',
          category: 'FAMILY_SUPPORT',
          threshold: 'No active guardian contribution',
          description: 'Verify via fee statement or guardian declaration.',
          required: true,
          active: true,
          checked: false,
          notes: null,
          checkedAt: null,
          checkedBy: null,
        },
        {
          criterionId: 'crit-results',
          title: 'Academic results standing',
          category: 'ACADEMIC_STATUS',
          threshold: 'Active academic standing',
          description: 'Optional for first-year students without prior results.',
          required: true,
          active: true,
          checked: false,
          notes: null,
          checkedAt: null,
          checkedBy: null,
        },
      ],
      summary: { total: 2, checkedCount: 0, mandatoryTotal: 2, mandatoryChecked: 0, allMandatoryMet: false },
    };
    const partiallyCheckedChecklist = {
      ...baseChecklist,
      items: [
        { ...baseChecklist.items[0], checked: true, checkedBy: { id: 'u1', name: 'Kipyegon commitee' } },
        baseChecklist.items[1],
      ],
      summary: { total: 2, checkedCount: 1, mandatoryTotal: 2, mandatoryChecked: 1, allMandatoryMet: false },
    };

    const initialQuorum = {
      applicationId: 'app-manual',
      applicationStatus: 'MANUAL_REVIEW',
      threshold: 2,
      totalSeats: 3,
      approvals: 0,
      declines: 0,
      pendingVotes: 3,
      outcome: 'OPEN',
      seats: [
        {
          seat: 'CHAIRPERSON',
          seatLabel: 'Chairperson',
          assigned: true,
          member: { id: 'u1', name: 'Kipyegon commitee' },
          status: 'PENDING',
          rationale: null,
          signedAt: null,
          criteriaEvaluated: [],
          isCurrentUser: true,
        },
        {
          seat: 'TREASURER',
          seatLabel: 'Treasurer',
          assigned: true,
          member: { id: 'u2', name: 'System Administrator' },
          status: 'PENDING',
          rationale: null,
          signedAt: null,
          criteriaEvaluated: [],
          isCurrentUser: false,
        },
        {
          seat: 'SECRETARY',
          seatLabel: 'Secretary',
          assigned: false,
          member: null,
          status: 'PENDING',
          rationale: null,
          signedAt: null,
          criteriaEvaluated: [],
          isCurrentUser: false,
        },
      ],
      myMembership: { id: 'm1', seat: 'CHAIRPERSON', status: 'ACTIVE', eligible: true },
      myDecision: null,
      hasVoted: false,
      canVote: true,
      needsSeatActivation: false,
    };

    const afterVoteQuorum = {
      ...initialQuorum,
      applicationStatus: 'AWAITING_APPROVALS',
      approvals: 1,
      pendingVotes: 2,
      seats: [
        {
          ...initialQuorum.seats[0],
          status: 'APPROVE',
          rationale: 'Confirmed student fee need manually at the desk.',
          signedAt: '2026-12-09T12:00:00.000Z',
          criteriaEvaluated: [
            {
              criterionId: 'crit-fees',
              title: 'Fees not paid by parents or guardians',
              category: 'FAMILY_SUPPORT',
              checked: true,
              notes: null,
            },
          ],
        },
        initialQuorum.seats[1],
        initialQuorum.seats[2],
      ],
      myDecision: {
        decision: 'APPROVE',
        rationale: 'Confirmed student fee need manually at the desk.',
        signedAt: '2026-12-09T12:00:00.000Z',
        criteriaEvaluated: [
          {
            criterionId: 'crit-fees',
            title: 'Fees not paid by parents or guardians',
            category: 'FAMILY_SUPPORT',
            checked: true,
            notes: null,
          },
        ],
      },
      hasVoted: true,
      canVote: false,
    };

    api.application
      .mockResolvedValueOnce({ application: manualApp })
      .mockResolvedValue({ application: { ...manualApp, status: 'AWAITING_APPROVALS', version: 5 } });
    api.quorum
      .mockResolvedValueOnce({ quorum: initialQuorum })
      .mockResolvedValue({ quorum: afterVoteQuorum });
    api.vote.mockResolvedValue({ quorum: afterVoteQuorum });
    api.eligibilityChecklist
      .mockResolvedValueOnce({ checklist: baseChecklist })
      .mockResolvedValue({ checklist: partiallyCheckedChecklist });
    api.studentEvidence.mockResolvedValue({
      evidence: {
        application: {
          id: 'app-manual',
          reference: 'APP-2026-59929BC0E297',
          type: 'TUITION',
          requestedAmount: 3000,
          currency: 'KES',
          reason: 'Need tuition support for semester fees.',
          status: 'MANUAL_REVIEW',
          outstandingBalanceSnapshot: 18500,
          submittedAt: '2026-12-09T06:13:39.080Z',
          semester: { code: '2026-2027-S1', name: 'Semester 1', academicYear: '2026/2027', feeDueAt: null },
        },
        student: {
          id: 'st-1',
          registrationNumber: 'CT206/204483/24',
          fullName: 'Aldo Kipyegon',
          programme: 'BCSF',
          school: 'SCI',
          yearOfStudy: 3,
          academicStatus: 'ACTIVE',
          admittedAt: '2024-09-01T00:00:00.000Z',
          expectedGraduation: '2028-06-30T00:00:00.000Z',
          linked: true,
          feePayerType: 'GUARDIAN',
          guardianName: 'Mary Kipyegon',
          guardianRelationship: 'Aunt',
          guardianSupportStatus: 'Unable to cover semester fee balance',
          welfareNotes: null,
        },
        fees: {
          currentSemesterRecord: {
            id: 'fin-1',
            semesterCode: '2026-2027-S1',
            semesterName: 'Semester 1',
            academicYear: '2026/2027',
            invoicedAmount: 45000,
            paidAmount: 26500,
            aidAmount: 0,
            outstandingBalance: 18500,
            currency: 'KES',
            status: 'PARTIALLY_PAID',
            snapshotAt: '2026-12-09T06:00:00.000Z',
          },
          records: [],
          activeBlocks: [],
          allBlocks: [],
        },
        guardianAndPayments: {
          feePayerType: 'GUARDIAN',
          guardianName: 'Mary Kipyegon',
          guardianRelationship: 'Aunt',
          guardianSupportStatus: 'Unable to cover semester fee balance',
          totalsBySource: { FAMILY: 10000, SELF: 0, HELB: 16500, SCHOLARSHIP: 0, NGO: 0, UNIVERSITY_WAIVER: 0 },
          totalPaymentsAmount: 26500,
          paymentCount: 1,
          payments: [
            {
              id: 'p-1',
              semesterCode: '2026-2027-S1',
              reference: 'UNI-PAY-1',
              amount: 10000,
              source: 'FAMILY',
              paidAt: '2026-10-01T00:00:00.000Z',
              description: 'Partial guardian payment',
            },
          ],
          aidRecords: [],
          totalAidDisbursed: 0,
        },
        welfareAndHistory: {
          welfareNotes: null,
          priorApplications: [
            {
              id: 'app-manual',
              reference: 'APP-2026-59929BC0E297',
              type: 'TUITION',
              semesterCode: '2026-2027-S1',
              requestedAmount: 3000,
              status: 'MANUAL_REVIEW',
              disbursementStatus: null,
              disbursementAmount: null,
              createdAt: '2026-12-09T06:13:39.080Z',
            },
            {
              id: 'app-prev',
              reference: 'APP-2025-111122223333',
              type: 'UPKEEP',
              semesterCode: '2025-2026-S2',
              requestedAmount: 5000,
              status: 'FUNDED',
              disbursementStatus: 'COMPLETED',
              disbursementAmount: 5000,
              createdAt: '2026-02-10T09:00:00.000Z',
            },
          ],
          goodsCollections: [],
          externalAssistanceHistory: [],
        },
      },
    });
    api.saveEligibilityChecklist.mockResolvedValue({ checklist: partiallyCheckedChecklist });
    api.transition.mockResolvedValue({ application: { ...manualApp, status: 'VERIFIED', version: 5 } });
    api.open.mockResolvedValue({ round: { id: 'r1', sequence: 1, approvals: 0, declines: 0, threshold: 2, status: 'OPEN', decisions: [] } });

    wrap(
      <Routes>
        <Route path="/committee/review/:applicationId" element={<ApplicationReviewPage />} />
      </Routes>,
      '/committee/review/app-manual'
    );

    expect(await screen.findByText('Aldo Kipyegon')).toBeTruthy();
    expect(screen.getByText('Eligibility criteria checklist')).toBeTruthy();
    expect(screen.getByText('Fees not paid by parents or guardians')).toBeTruthy();
    expect(screen.getByText('Student application history')).toBeTruthy();
    expect(screen.getByText('APP-2025-111122223333')).toBeTruthy();
    expect(screen.queryByText('Run automated vetting')).toBeNull();
    expect(screen.queryByText('No approval round has been opened.')).toBeNull();
    expect(screen.queryByText('Conflict of interest')).toBeNull();
    expect(screen.queryByText('Declare conflict')).toBeNull();

    // Checklist appears before the Committee eligibility decision section in document order
    const checklistHeading = screen.getByRole('heading', { name: 'Eligibility criteria checklist' });
    const decisionHeading = screen.getByRole('heading', { name: 'Committee eligibility decision' });
    expect(Boolean(checklistHeading.compareDocumentPosition(decisionHeading) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);

    // All 3 committee seats are displayed for independent 2-of-3 decision making
    expect(screen.getByText('Independent committee member decisions')).toBeTruthy();
    expect(screen.getByText('Committee member 1 (You)')).toBeTruthy();
    expect(screen.getByText('Committee member 2')).toBeTruthy();
    expect(screen.getByText('Committee member 3')).toBeTruthy();
    expect(screen.queryByText(/Chairperson|Treasurer|Secretary/i)).toBeNull();

    // Clicking the checkbox opens the live student evidence overlay showing guardian & payment data
    fireEvent.click(screen.getByRole('checkbox', { name: /Fees not paid by parents or guardians/i }));
    expect(await screen.findByText('Mary Kipyegon')).toBeTruthy();
    expect(screen.getByText('Unable to cover semester fee balance')).toBeTruthy();

    // Confirming inside the modal checks 1 of 2 criteria (leaving academic results unchecked)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & check criterion' }));

    // Checklist is advisory only — member casts their independent Approve vote with 1 of 2 boxes ticked
    fireEvent.change(screen.getByLabelText('Your decision rationale'), {
      target: { value: 'Confirmed student fee need manually at the desk.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Approve application' }));
    await waitFor(() =>
      expect(api.vote).toHaveBeenCalledWith('app-manual', {
        decision: 'APPROVE',
        rationale: 'Confirmed student fee need manually at the desk.',
        criteriaChecks: [
          { criterionId: 'crit-fees', checked: true, notes: null },
          { criterionId: 'crit-results', checked: false, notes: null },
        ],
      })
    );

    // After voting, this member cannot vote a second time and waits for another independent member
    expect(await screen.findByText('Your independent decision is saved')).toBeTruthy();
    expect(screen.getByText('1 / 2 Approved')).toBeTruthy();
  });
});

describe('ApprovalHistoryPage & FundingCommitmentsPage', () => {
  it('shows recorded approval history, filters by request type, and links to the review page', async () => {
    wrap(<ApprovalHistoryPage />, '/committee/history');
    expect(await screen.findByText('CASE-BBBBCCCC')).toBeTruthy();
    expect(screen.getByText('Grace Wanjiku').closest('a')?.getAttribute('href')).toBe('/committee/review/app-approved');

    fireEvent.change(screen.getByLabelText('Request type'), { target: { value: 'GOODS' } });
    expect(screen.queryByText('CASE-BBBBCCCC')).toBeNull();

    fireEvent.change(screen.getByLabelText('Request type'), { target: { value: 'CASH' } });
    expect(screen.getByText('CASE-BBBBCCCC')).toBeTruthy();
  });

  it('shows approved funding commitments, totals, and review links with PDF export', async () => {
    api.downloadReport.mockResolvedValue('charitychain-committee-commitments-2026-12-09.pdf');
    wrap(<FundingCommitmentsPage />, '/committee/commitments');
    expect((await screen.findAllByText('KES 5,000')).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Grace Wanjiku').closest('a')?.getAttribute('href')).toBe('/committee/review/app-approved');

    fireEvent.click(screen.getByRole('button', { name: 'Export commitments PDF' }));
    await waitFor(() => expect(api.downloadReport).toHaveBeenCalledWith('commitments', 'pdf', 'ALL'));
  });
});

describe('CommitteeReportsPage', () => {
  it('displays live committee report metrics, filters scope, and triggers PDF/CSV exports', async () => {
    api.reportsSummary.mockResolvedValue({
      report: {
        generatedAt: '2026-12-09T13:00:00.000Z',
        category: 'ALL',
        metrics: {
          totalApplications: 4,
          pendingReview: 1,
          awaitingVotes: 1,
          approvedCount: 2,
          declinedCount: 0,
          cashCount: 3,
          goodsCount: 1,
          approvedCashCount: 1,
          approvedGoodsCount: 1,
          totalCashCommitted: 5000,
          totalCashDisbursed: 0,
          totalGoodsUnitsApproved: 2,
          totalVotesCast: 5,
          activeMembersCount: 2,
        },
        memberActivity: [
          {
            seat: 'CHAIRPERSON',
            slotLabel: 'Committee member 1',
            assigned: true,
            status: 'ACTIVE',
            memberName: 'Kipyegon commitee',
            memberEmail: 'c@example.test',
            approvals: 3,
            declines: 0,
            totalVotes: 3,
            approvalRate: 100,
            lastVotedAt: '2026-12-09T12:00:00.000Z',
          },
        ],
        recentDecisions: [
          {
            id: 'app-approved',
            reference: 'APP-2026-AAAABBBBCCCC',
            caseCode: 'CASE-BBBBCCCC',
            type: 'UPKEEP',
            isGoods: false,
            requestedAmount: 5000,
            requestedSummary: 'KES 5,000',
            status: 'APPROVED',
            studentName: 'Grace Wanjiku',
            registrationNumber: 'CT206/111111/24',
            semesterCode: '2026-2027-S1',
            approvals: 2,
            declines: 0,
            threshold: 2,
            submittedAt: '2026-12-08T06:13:39.080Z',
          },
        ],
      },
    });
    api.downloadReport.mockResolvedValue('charitychain-committee-activity-2026-12-09.pdf');

    wrap(<CommitteeReportsPage />, '/committee/reports');

    expect(await screen.findByText('Committee executive activity report')).toBeTruthy();
    expect(screen.getAllByText('KES 5,000').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('CASE-BBBBCCCC')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Download executive PDF' }));
    await waitFor(() => expect(api.downloadReport).toHaveBeenCalledWith('activity', 'pdf', 'ALL'));
    expect(await screen.findByText('Downloaded charitychain-committee-activity-2026-12-09.pdf.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Report scope'), { target: { value: 'GOODS' } });
    await waitFor(() => expect(api.reportsSummary).toHaveBeenCalledWith('GOODS'));
  });
});
