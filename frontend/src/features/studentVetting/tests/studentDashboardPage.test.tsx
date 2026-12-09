import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudentDashboardPage } from '../../../pages/student/StudentDashboardPage';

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

function renderStudentDashboard() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <StudentDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('StudentDashboardPage', () => {
  it('displays activeSemester guidance when no financial statement is synced and lists manual review applications', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/university-records/me')) {
        return jsonResponse({
          record: {
            student: {
              id: 'student-1',
              registrationNumber: 'CT206/204483/24',
              fullName: 'Aldo Kipyegon',
              programme: 'BSc. in Computer Security and Forensics (BCSF)',
              school: 'School of Computing and Informatics',
              yearOfStudy: 3,
              academicStatus: 'ACTIVE',
            },
            activeSemester: {
              code: '2026-2027-S1',
              name: 'Semester 1',
              academicYear: '2026/2027',
              feeDueAt: '2026-12-15T00:00:00Z',
              active: true,
            },
            financialRecords: [],
            aidRecords: [],
            financeBlocks: [
              {
                id: 'block-1',
                semesterCode: '2026-2027-S1',
                blockType: 'FEE_HOLD',
                reason: 'Fee clearance confirmation pending',
                blockedAt: '2026-11-20T00:00:00Z',
                resolvedAt: null,
              },
            ],
          },
        });
      }

      if (url.includes('/api/v1/applications/mine')) {
        return jsonResponse({
          items: [
            {
              id: 'app-1',
              reference: 'APP-2026-8326C8FD2835',
              type: 'TUITION',
              requestedAmount: '25000',
              status: 'MANUAL_REVIEW',
              semester: { code: '2026-2027-S1', name: 'Semester 1' },
              committeeQuorum: {
                threshold: 2,
                totalSeats: 3,
                approvals: 1,
                declines: 0,
                pendingVotes: 2,
                outcome: 'OPEN',
                seats: [
                  {
                    seat: 'CHAIRPERSON',
                    seatLabel: 'Chairperson',
                    status: 'APPROVE',
                    rationale: 'Verified pending fee balance on student statement.',
                    signedAt: '2026-11-28T10:05:00Z',
                    criteriaEvaluated: [
                      { criterionId: 'c1', title: 'Pending school fees', category: 'FEES_AND_FINANCE', checked: true },
                    ],
                  },
                  {
                    seat: 'TREASURER',
                    seatLabel: 'Treasurer',
                    status: 'PENDING',
                    rationale: null,
                    signedAt: null,
                    criteriaEvaluated: [],
                  },
                  {
                    seat: 'SECRETARY',
                    seatLabel: 'Secretary',
                    status: 'PENDING',
                    rationale: null,
                    signedAt: null,
                    criteriaEvaluated: [],
                  },
                ],
                checkedCriteria: [
                  { criterionId: 'c1', title: 'Pending school fees', category: 'FEES_AND_FINANCE', notes: null },
                ],
              },
              history: [
                {
                  toStatus: 'MANUAL_REVIEW',
                  reason: 'VETTING_RUN:run-991',
                  version: 2,
                  createdAt: '2026-11-28T10:00:00Z',
                },
              ],
            },
          ],
        });
      }

      if (url.includes('/api/v1/goods-collections/student/overview')) {
        return jsonResponse({
          policy: {
            maximumCategories: 3,
            maximumTotalUnits: 6,
            cooldownDays: 14,
            reservationMinutes: 45,
          },
          eligibility: { eligible: true },
          stock: [{ id: 'batch-1', itemName: 'Maize flour 2kg', availableQuantity: 12 }],
        });
      }

      if (url.includes('/api/v1/goods-collections/mine')) {
        return jsonResponse({
          items: [
            {
              id: 'col-1',
              reference: 'GOODS-2026-AB12CD',
              status: 'PENDING_CONFIRMATION',
            },
          ],
        });
      }

      return jsonResponse({});
    });

    renderStudentDashboard();

    expect(await screen.findByText('CT206/204483/24')).toBeInTheDocument();
    expect(screen.getByText('Fee statement pending sync')).toBeInTheDocument();
    expect(screen.getByText(/Active term: Semester 1 \(2026\/2027\)/i)).toBeInTheDocument();
    expect(screen.getByText(/1 active finance hold on your record/i)).toBeInTheDocument();
    expect(screen.getAllByText('APP-2026-8326C8FD2835').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('MANUAL REVIEW').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Committee decisions on your requests')).toBeInTheDocument();
    expect(screen.getByText('Committee member 1')).toBeInTheDocument();
    expect(screen.getByText('Committee member 2')).toBeInTheDocument();
    expect(screen.getByText('Committee member 3')).toBeInTheDocument();
    expect(screen.queryByText(/Chairperson|Treasurer|Secretary/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Verified pending fee balance on student statement\./i)).toBeInTheDocument();
    expect(screen.getByText('Pending school fees')).toBeInTheDocument();
    expect(screen.getByText('Assessment')).toHaveAttribute(
      'href',
      '/student/applications/app-1/vetting'
    );
    expect(screen.queryByText(/Need Index/i)).not.toBeInTheDocument();
    expect(screen.getByText('Live status sync')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Request in-stock physical goods/i })).toHaveAttribute(
      'href',
      '/student/apply?type=GOODS'
    );
  });

  it('shows synced fee balance, handles unavailable goods policy gracefully, and supports manual refresh', async () => {
    let balance = '42500';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/university-records/me')) {
        return jsonResponse({
          record: {
            student: {
              id: 'student-2',
              registrationNumber: 'CT101/111111/23',
              fullName: 'Grace Wanjiku',
              programme: 'BSc. Computer Science',
              school: 'School of Computing and Informatics',
              yearOfStudy: 2,
              academicStatus: 'ACTIVE',
            },
            activeSemester: {
              code: '2026-2027-S1',
              name: 'Semester 1',
              academicYear: '2026/2027',
              active: true,
            },
            financialRecords: [
              {
                semester: {
                  code: '2026-2027-S1',
                  name: 'Semester 1',
                  academicYear: '2026/2027',
                  active: true,
                },
                invoicedAmount: '60000',
                paidAmount: '17500',
                aidAmount: '0',
                outstandingBalance: balance,
                status: 'OUTSTANDING',
              },
            ],
            aidRecords: [],
            financeBlocks: [],
          },
        });
      }

      if (url.includes('/api/v1/applications/mine')) {
        return jsonResponse({ items: [] });
      }

      if (url.includes('/api/v1/goods-collections/student/overview')) {
        return jsonResponse({ message: 'No active goods collection policy.' }, 503);
      }

      if (url.includes('/api/v1/goods-collections/mine')) {
        return jsonResponse({ items: [] });
      }

      return jsonResponse({});
    });

    renderStudentDashboard();

    expect(await screen.findByText('KES 42,500')).toBeInTheDocument();
    expect(screen.getByText(/No active finance blocks/i)).toBeInTheDocument();
    expect(screen.getByText(/You have not made an assistance request yet/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Apply for goods/i })).toHaveAttribute(
      'href',
      '/student/apply?type=GOODS'
    );

    balance = '20000';
    fireEvent.click(screen.getByRole('button', { name: /Refresh/i }));
    expect(await screen.findByText('KES 20,000')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalled();
  });
});
