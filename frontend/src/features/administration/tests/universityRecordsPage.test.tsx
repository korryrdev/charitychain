import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UniversityRecordsAdminPage } from '../../../pages/admin/UniversityRecordsAdminPage';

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

const sampleStudents = [
  {
    id: 'st-1',
    registrationNumber: 'CT206/204483/24',
    fullName: 'Aldo Kipyegon',
    programme: 'BSc. in Computer Security and Forensics (BCSF)',
    school: 'School of Computing and Informatics',
    yearOfStudy: 3,
    academicStatus: 'ACTIVE',
    linked: true,
  },
  {
    id: 'st-2',
    registrationNumber: 'CT101/110202/25',
    fullName: 'Grace Wanjiku',
    programme: 'BSc. in Nursing',
    school: 'School of Health Sciences',
    yearOfStudy: 2,
    academicStatus: 'DEFERRED',
    linked: false,
  },
];

describe('UniversityRecordsAdminPage', () => {
  it('renders registry summary, filters students, and loads live university dossiers', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/students')) {
        return jsonResponse({ items: sampleStudents, total: 2, page: 1, pageSize: 100 });
      }
      if (url.endsWith('/university-records/st-1')) {
        return jsonResponse({
          activeSemester: { code: '2026-S1', name: 'Semester 1 2026/2027' },
          financialRecords: [
            {
              invoicedAmount: '45000',
              paidAmount: '15000',
              aidAmount: '0',
              outstandingBalance: '30000',
              currency: 'KES',
              status: 'PARTIAL',
            },
          ],
          payments: [
            { id: 'p-1', reference: 'MPESA-1', amount: '2000', source: 'FAMILY', paidAt: '2026-10-10T00:00:00Z' },
          ],
          aidRecords: [],
          financeBlocks: [],
        });
      }
      if (url.endsWith('/university-records/st-2')) {
        return jsonResponse({
          activeSemester: { code: '2026-S1', name: 'Semester 1 2026/2027' },
          financialRecords: [
            {
              invoicedAmount: '50000',
              paidAmount: '45000',
              aidAmount: '5000',
              outstandingBalance: '0',
              currency: 'KES',
              status: 'SETTLED',
            },
          ],
          payments: [],
          aidRecords: [],
          financeBlocks: [],
        });
      }

      return jsonResponse({ error: { message: `Unhandled URL: ${url}` } }, 404);
    });

    render(
      <MemoryRouter>
        <UniversityRecordsAdminPage />
      </MemoryRouter>
    );

    expect((await screen.findAllByText('CT206/204483/24')).length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByText('KES 30,000')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /CT101\/110202\/25/i }));
    await waitFor(() => expect(screen.getByText('KES 45,000')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Unclaimed' }));
    expect(screen.queryAllByText('CT206/204483/24')).toHaveLength(0);
    expect(screen.getAllByText('CT101/110202/25').length).toBeGreaterThanOrEqual(1);
  });
});
