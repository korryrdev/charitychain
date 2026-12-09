import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VettingFactors } from '../components/VettingFactors';
import { VettingResultPage } from '../../../pages/student/VettingResultPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('vetting presentation', () => {
  it('shows factor explanations and points without exposing a raw university record', () => {
    const html = renderToStaticMarkup(
      createElement(VettingFactors, {
        factors: [
          {
            factor: 'MICRO_PAYMENTS',
            outcome: 'MATCHED',
            points: '40',
            maximumPoints: '40',
            explanation: 'Irregular payments were found.',
          },
        ],
      })
    );
    expect(html).toContain('Payment pattern');
    expect(html).toContain('40');
    expect(html).not.toContain('registrationNumber');
  });

  it('shows live committee checklist assessment and decision note on student assessment page without automated vetting copy', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/approvals/applications/app-1/quorum')) {
        return jsonResponse({
          quorum: {
            applicationId: 'app-1',
            applicationStatus: 'APPROVED',
            threshold: 2,
            totalSeats: 3,
            approvals: 2,
            declines: 0,
            pendingVotes: 1,
            outcome: 'APPROVED',
            seats: [
              {
                seat: 'CHAIRPERSON',
                seatLabel: 'Chairperson',
                assigned: true,
                member: null,
                status: 'APPROVE',
                rationale: 'Verified fee arrears and guardian hardship.',
                signedAt: '2026-12-09T11:30:00.000Z',
                criteriaEvaluated: [
                  { criterionId: 'c1', title: 'Pending school fees', category: 'FEES_AND_FINANCE', checked: true },
                ],
              },
              {
                seat: 'TREASURER',
                seatLabel: 'Treasurer',
                assigned: true,
                member: null,
                status: 'APPROVE',
                rationale: 'Concur on upkeep allocation.',
                signedAt: '2026-12-09T11:35:00.000Z',
                criteriaEvaluated: [],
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
              },
            ],
          },
        });
      }
      if (url.includes('/vetting/applications/app-1/checklist')) {
        return jsonResponse({
          checklist: {
            applicationId: 'app-1',
            locked: false,
            items: [
              {
                criterionId: 'c1',
                title: 'Pending school fees',
                category: 'FEES_AND_FINANCE',
                threshold: 'Balance over KES 5,000',
                description: null,
                required: true,
                active: true,
                checked: true,
                notes: 'Verified KES 18,500 balance on fee statement.',
                checkedAt: '2026-12-09T11:30:00.000Z',
                checkedBy: { id: 'u-rev', name: 'Committee Reviewer' },
              },
              {
                criterionId: 'c2',
                title: 'Academic status',
                category: 'ACADEMIC_STATUS',
                threshold: null,
                description: null,
                required: false,
                active: true,
                checked: false,
                notes: null,
                checkedAt: null,
                checkedBy: null,
              },
            ],
            summary: { total: 2, checkedCount: 1, mandatoryTotal: 1, mandatoryChecked: 1, allMandatoryMet: true },
          },
        });
      }
      return jsonResponse({
        application: {
          id: 'app-1',
          reference: 'APP-2026-11996200',
          type: 'UPKEEP',
          requestedAmount: '5000',
          status: 'VERIFIED',
          semester: { code: '2026-2027-S1', name: 'Semester 1' },
          history: [
            { toStatus: 'SUBMITTED', reason: 'STUDENT_SUBMITTED', version: 2, createdAt: '2026-12-09T10:00:00.000Z' },
            {
              toStatus: 'VERIFIED',
              reason: 'Verified pending fee balance and guardian hardship.',
              version: 3,
              createdAt: '2026-12-09T11:33:00.000Z',
            },
          ],
        },
      });
    });

    render(
      <MemoryRouter initialEntries={['/student/applications/app-1/vetting']}>
        <Routes>
          <Route path="/student/applications/:applicationId/vetting" element={<VettingResultPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Committee eligibility checklist')).toBeInTheDocument();
    expect(screen.getByText('Independent 3-member committee votes')).toBeInTheDocument();
    expect(screen.getByText('Committee member 1')).toBeInTheDocument();
    expect(screen.getByText('Committee member 2')).toBeInTheDocument();
    expect(screen.getByText('Committee member 3')).toBeInTheDocument();
    expect(screen.queryByText(/Chairperson|Treasurer|Secretary/i)).not.toBeInTheDocument();
    expect(screen.getByText('2 approved · 0 rejected')).toBeInTheDocument();
    expect(screen.getAllByText('Pending school fees').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Confirmed by committee')).toBeInTheDocument();
    expect(screen.getByText('Verified pending fee balance and guardian hardship.')).toBeInTheDocument();
    expect(screen.queryByText(/automated vetting/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Need Index/i)).not.toBeInTheDocument();
  });
});
