import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminDashboardPage } from '../../../pages/admin/AdminDashboardPage';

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

describe('AdminDashboardPage', () => {
  it('renders live overview metrics, operational snapshot cards, and all 8 workspace links', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      jsonResponse({
        overview: {
          users: 4,
          activeStudents: 1,
          applications: 1,
          disbursements: 0,
          goodsCollections: 0,
          auditEvents: 26,
          openAnomalies: 0,
          availableInventoryUnits: 0,
          confirmedMoneyDonations: 1,
          confirmedMoneyValue: '2',
          verifiedPhysicalDonations: 0,
          malkiaCases: 2,
          donationLots: 1,
          pendingBankDeposits: 0,
        },
      })
    );

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('KES 2')).toBeInTheDocument();
    expect(screen.getByText('1 confirmed money donation')).toBeInTheDocument();
    expect(screen.getByText('1 application · 2 Web3 cases')).toBeInTheDocument();
    expect(screen.getByText('26 retained audit events')).toBeInTheDocument();
    expect(screen.getByText('Active students')).toBeInTheDocument();
    expect(screen.getByText('Registered accounts')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Malkia Web3 workspace/i })).toHaveAttribute(
      'href',
      '/app/cases'
    );
    expect(screen.queryByText(/`CTxxx\/xxxxxx\/yy`/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('downloads PDF and CSV operational reports from the admin dashboard', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/administration/reports/donations?format=csv')) {
        return new Response('Reference,Category\r\nMNY-1,MONEY\r\n', {
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': 'attachment; filename="charitychain-donations-report-2026-12-09.csv"',
          },
        });
      }
      if (url.includes('/administration/reports/overview?format=pdf')) {
        return new Response('%PDF-1.4\n%%EOF\n', {
          status: 200,
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': 'attachment; filename="charitychain-overview-report-2026-12-09.pdf"',
          },
        });
      }
      return jsonResponse({
        overview: {
          users: 4,
          activeStudents: 1,
          applications: 1,
          disbursements: 0,
          goodsCollections: 0,
          auditEvents: 26,
          openAnomalies: 0,
          availableInventoryUnits: 1,
          confirmedMoneyDonations: 3,
          confirmedMoneyValue: '524',
          verifiedPhysicalDonations: 1,
          malkiaCases: 0,
          donationLots: 3,
          pendingBankDeposits: 0,
        },
      });
    });

    const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-report');
    const revokeObjectUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Download operational reports')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Download report' }));
    expect(await screen.findByText('Downloaded charitychain-overview-report-2026-12-09.pdf.')).toBeInTheDocument();

    const csvButtons = screen.getAllByRole('button', { name: 'Download CSV' });
    fireEvent.click(csvButtons[1]);
    expect(await screen.findByText('Downloaded charitychain-donations-report-2026-12-09.csv.')).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/administration/reports/overview?format=pdf'),
      expect.objectContaining({ credentials: 'include' })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/administration/reports/donations?format=csv'),
      expect.objectContaining({ credentials: 'include' })
    );
    expect(createObjectUrl).toHaveBeenCalledTimes(2);
    revokeObjectUrl.mockRestore();
  });

  it('displays committee decisions, decision rationales, and checked criteria on the admin dashboard', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({
        overview: {
          users: 4,
          activeStudents: 2,
          applications: 1,
          disbursements: 0,
          goodsCollections: 0,
          auditEvents: 26,
          openAnomalies: 0,
          availableInventoryUnits: 5,
          confirmedMoneyDonations: 2,
          confirmedMoneyValue: '1000',
          verifiedPhysicalDonations: 1,
          committeeDecisions: [
            {
              applicationId: 'app-adero',
              reference: 'APP-2026-119962AA',
              type: 'UPKEEP',
              requestedAmount: 5000,
              currency: 'KES',
              status: 'VERIFIED',
              semesterCode: '2026-2027-S1',
              student: {
                id: 'stu-adero',
                fullName: 'Adero Student',
                registrationNumber: 'CT206/119962/24',
                programme: 'BCSF',
              },
              decidedAction: 'VERIFIED',
              decisionNote: 'Guardian unable to cover balance; verified for upkeep support.',
              decidedBy: 'Kipyegon commitee',
              decidedAt: '2026-12-09T11:33:00.000Z',
              checkedCount: 2,
              totalCriteria: 3,
              quorum: { threshold: 2, totalSeats: 3, approvals: 2, declines: 0, outcome: 'APPROVED' },
              seats: [
                {
                  seat: 'CHAIRPERSON',
                  seatLabel: 'Chairperson',
                  memberName: 'Kipyegon commitee',
                  assigned: true,
                  status: 'APPROVE',
                  rationale: 'Fee balance confirmed.',
                  signedAt: '2026-12-09T11:30:00.000Z',
                  criteriaEvaluated: [
                    { criterionId: 'c1', title: 'pending school fees', category: 'FEES_AND_FINANCE', checked: true },
                  ],
                },
                {
                  seat: 'TREASURER',
                  seatLabel: 'Treasurer',
                  memberName: 'System Administrator',
                  assigned: true,
                  status: 'APPROVE',
                  rationale: 'Second independent approval.',
                  signedAt: '2026-12-09T11:33:00.000Z',
                  criteriaEvaluated: [],
                },
                {
                  seat: 'SECRETARY',
                  seatLabel: 'Secretary',
                  memberName: null,
                  assigned: false,
                  status: 'PENDING',
                  rationale: null,
                  signedAt: null,
                  criteriaEvaluated: [],
                },
              ],
              criteriaEvaluated: [
                {
                  criterionId: 'c1',
                  title: 'pending school fees',
                  category: 'FEES_AND_FINANCE',
                  checked: true,
                  notes: 'KES 18,500 balance confirmed',
                  checkedByName: 'Kipyegon commitee',
                  checkedAt: '2026-12-09T11:33:00.000Z',
                },
                {
                  criterionId: 'c2',
                  title: 'supported by guardians',
                  category: 'FAMILY_SUPPORT',
                  checked: true,
                  notes: null,
                  checkedByName: 'Kipyegon commitee',
                  checkedAt: '2026-12-09T11:33:00.000Z',
                },
              ],
              approvalRound: null,
            },
          ],
        },
      })
    );

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Committee decisions & influencing criteria')).toBeInTheDocument();
    expect(screen.getByText('Adero Student')).toBeInTheDocument();
    expect(screen.getByText('Guardian unable to cover balance; verified for upkeep support.')).toBeInTheDocument();
    expect(screen.getByText('3-Member committee votes (2-of-3 quorum)')).toBeInTheDocument();
    expect(screen.getByText('System Administrator')).toBeInTheDocument();
    expect(screen.getByText('2/2 Approved · 0/2 Rejected')).toBeInTheDocument();
    expect(screen.getAllByText('pending school fees').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('supported by guardians')).toBeInTheDocument();
    expect(screen.getByText('Influencing criteria checked (2 of 3)')).toBeInTheDocument();
  });

  it('displays rejected donor drop-off declarations escalated from the clerk desk', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({
        overview: {
          users: 4,
          activeStudents: 2,
          applications: 1,
          disbursements: 0,
          goodsCollections: 0,
          auditEvents: 26,
          openAnomalies: 0,
          availableInventoryUnits: 5,
          confirmedMoneyDonations: 2,
          confirmedMoneyValue: '1000',
          verifiedPhysicalDonations: 1,
          rejectedDeclarationsCount: 1,
          rejectedDeclarations: [
            {
              id: 'dec-rej-1',
              referenceCode: 'DEC-XYZ999',
              donorName: 'Amina Wanjiru',
              donorPhone: '*******5678',
              donorEmail: 'amina@example.test',
              kind: 'GOODS',
              rejectionReason: 'Donor declared 10 bars of soap but delivered only 6.',
              rejectedAt: '2026-12-10T09:15:00.000Z',
              rejectedBy: { id: 'clerk-1', name: 'Desk Clerk One', email: 'clerk1@example.test' },
              lines: [{ lineType: 'GOODS', itemName: 'Bar soap', quantity: 10, unit: 'bar' }],
            },
          ],
        },
      })
    );

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    expect(await screen.findByText(/Rejected donor drop-off declarations \(1\)/)).toBeInTheDocument();
    expect(screen.getByText('DEC-XYZ999')).toBeInTheDocument();
    expect(screen.getByText('Amina Wanjiru')).toBeInTheDocument();
    expect(screen.getByText(/Donor declared 10 bars of soap but delivered only 6\./)).toBeInTheDocument();
    expect(screen.getByText(/Desk Clerk One/)).toBeInTheDocument();
    expect(screen.getByText('Bar soap')).toBeInTheDocument();
    expect(screen.getAllByText(/10 bar/).length).toBeGreaterThanOrEqual(1);
  });
});
