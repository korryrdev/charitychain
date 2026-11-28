import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DonorIdentityRevealPage } from '../../../pages/admin/DonorIdentityRevealPage';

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

describe('DonorIdentityRevealPage', () => {
  it('loads masked donor references, opens the native reveal dialog, enforces >=10 char reason, and reveals audited identity', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/donors/references/') && url.endsWith('/reveal') && init?.method === 'POST') {
        return jsonResponse({
          donorRef: 'hmac_donor_ref_9876543210',
          name: 'Grace Wanjiru',
          displayMode: 'NAMED',
          isMasked: false,
          auditEventId: 'audit-evt-101',
        });
      }

      if (url.includes('/api/v1/donors/references')) {
        return jsonResponse({
          items: [
            {
              donorRef: 'hmac_donor_ref_9876543210',
              maskedName: 'G*** W******',
              displayMode: 'NAMED',
              donationCount: 3,
              isOptedIn: true,
              isMasked: true,
              lastActivityAt: '2026-11-28T10:00:00Z',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 50,
        });
      }

      return jsonResponse({ items: [] });
    });

    render(<DonorIdentityRevealPage />);

    expect(await screen.findByText('G*** W******')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reveal with reason' }));
    expect(await screen.findByText('Confirm audited donor reveal')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Justification reason'), {
      target: { value: 'too short' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm audited reveal' }));
    expect(await screen.findByText(/at least 10 characters is required/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Justification reason'), {
      target: { value: 'Auditing bank settlement discrepancy for Q4 reconciliation.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm audited reveal' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/v1\/donors\/references\/hmac_donor_ref_9876543210\/reveal$/),
        expect.objectContaining({ method: 'POST' })
      )
    );

    expect(await screen.findByText('Grace Wanjiru')).toBeInTheDocument();
    expect(screen.getByText('audit-evt-101')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Re-mask identity' }));
    expect(screen.queryByText('Grace Wanjiru')).not.toBeInTheDocument();
  });
});
