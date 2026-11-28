import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app/Providers';
import { authStore } from '../../../store/auth.store';
import { SecurityIncidentsPage } from '../../../pages/admin/SecurityIncidentsPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  authStore.clear();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderSecurityPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <AppProviders sessionLoader={async () => authStore.get().session}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SecurityIncidentsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </AppProviders>
  );
}

describe('SecurityIncidentsPage', () => {
  it('syncs audit events, supports server search/pagination, sorts columns, and refreshes audit ledger after session revocation', async () => {
    authStore.setSession({
      mfaVerified: true,
      roles: ['ADMINISTRATOR'],
      permissions: ['audit:read', 'system:administer'],
      user: {
        id: 'admin-1',
        email: 'admin@charitychain.org',
        fullName: 'System Administrator',
        role: 'ADMINISTRATOR',
      },
    } as never);

    let revoked = false;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/audit-logs/integrity')) {
        return jsonResponse({
          valid: true,
          checked: revoked ? 3 : 2,
          headHash: revoked ? '0xhead9999999999' : '0xhead1234567890',
        });
      }
      if (url.includes('/api/v1/audit-logs')) {
        const parsed = new URL(url, 'http://localhost');
        const q = parsed.searchParams.get('q');
        const page = Number(parsed.searchParams.get('page') ?? '1');

        if (q === 'ROLE') {
          return jsonResponse({
            items: [
              {
                id: 'ev-2',
                sequence: '2',
                action: 'USER_ROLE_UPDATED',
                entityType: 'USER',
                reason: 'Assigned treasurer permission',
                createdAt: '2026-11-28T11:00:00Z',
              },
            ],
            total: 1,
            page: 1,
            pageSize: 25,
          });
        }

        if (page === 2) {
          return jsonResponse({
            items: [
              {
                id: 'ev-0',
                sequence: '0',
                action: 'BOOTSTRAP_SEEDED',
                entityType: 'SYSTEM',
                reason: 'Initial roles provisioned',
                createdAt: '2026-11-28T08:00:00Z',
              },
            ],
            total: 30,
            page: 2,
            pageSize: 25,
          });
        }

        const items = [
          ...(revoked
            ? [
                {
                  id: 'ev-3',
                  sequence: '3',
                  action: 'SESSION_REVOKED',
                  entityType: 'SESSION',
                  reason: 'Session revoked via security workspace',
                  createdAt: '2026-11-28T12:00:00Z',
                },
              ]
            : []),
          {
            id: 'ev-2',
            sequence: '2',
            action: 'USER_ROLE_UPDATED',
            entityType: 'USER',
            reason: 'Assigned treasurer permission',
            createdAt: '2026-11-28T11:00:00Z',
          },
          {
            id: 'ev-1',
            sequence: '1',
            action: 'ADMIN_LOGIN',
            entityType: 'SESSION',
            reason: 'Initial login',
            createdAt: '2026-11-28T10:00:00Z',
          },
        ];

        return jsonResponse({
          items,
          total: revoked ? 31 : 30,
          page: 1,
          pageSize: 25,
        });
      }
      if (url.includes('/api/v1/sessions/sess-other') && init?.method === 'DELETE') {
        revoked = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/v1/sessions')) {
        return jsonResponse({
          sessions: [
            {
              id: 'sess-current',
              ipAddress: '127.0.0.1',
              userAgent: 'Firefox Linux',
              expiresAt: '2026-11-29T10:00:00Z',
              current: true,
            },
            ...(revoked
              ? []
              : [
                  {
                    id: 'sess-other',
                    ipAddress: '10.0.0.14',
                    userAgent: 'Chrome Mobile',
                    expiresAt: '2026-11-29T10:00:00Z',
                    current: false,
                  },
                ]),
          ],
        });
      }

      return jsonResponse({});
    });

    renderSecurityPage();

    expect(await screen.findByText('USER_ROLE_UPDATED')).toBeInTheDocument();
    expect(screen.getByText('0xhead1234567890')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Action' }));
    expect(screen.getByRole('columnheader', { name: 'Action' })).toHaveAttribute(
      'aria-sort',
      'ascending'
    );

    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(await screen.findByText('BOOTSTRAP_SEEDED')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Previous/i }));
    expect(await screen.findByText('USER_ROLE_UPDATED')).toBeInTheDocument();

    const searchInput = screen.getByLabelText('Search audit events');
    fireEvent.change(searchInput, { target: { value: 'ROLE' } });
    fireEvent.submit(searchInput.closest('form')!);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('q=ROLE'),
        expect.anything()
      )
    );
    fireEvent.change(searchInput, { target: { value: '' } });
    fireEvent.submit(searchInput.closest('form')!);

    fireEvent.click(screen.getByRole('tab', { name: /Active sessions/i }));
    expect(await screen.findByText('10.0.0.14')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/v1\/sessions\/sess-other$/),
        expect.objectContaining({ method: 'DELETE' })
      )
    );
    await waitFor(() => expect(screen.queryByText('10.0.0.14')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /Audit log/i }));
    expect(await screen.findByText('SESSION_REVOKED')).toBeInTheDocument();
    expect(screen.getByText('0xhead9999999999')).toBeInTheDocument();
  });

  it('completes in-page MFA setup and TOTP verification to flip status to Enabled', async () => {
    authStore.setSession({
      mfaVerified: false,
      roles: ['ADMINISTRATOR'],
      permissions: ['audit:read', 'system:administer'],
      user: {
        id: 'admin-1',
        email: 'admin@charitychain.org',
        fullName: 'System Administrator',
        role: 'ADMINISTRATOR',
      },
    } as never);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/public/auth/mfa/enable')) {
        return jsonResponse({
          totpURI: 'otpauth://totp/CharityChain:admin@charitychain.org?secret=JBSWY3DPEHPK3PXP',
          backupCodes: ['CODE-1111', 'CODE-2222'],
        });
      }
      if (url.includes('/api/v1/public/auth/mfa/verify')) {
        return jsonResponse({
          mfaVerified: true,
          roles: ['ADMINISTRATOR'],
          permissions: ['audit:read', 'system:administer'],
          user: {
            id: 'admin-1',
            email: 'admin@charitychain.org',
            fullName: 'System Administrator',
            role: 'ADMINISTRATOR',
          },
        });
      }
      if (url.includes('/api/v1/audit-logs/integrity')) {
        return jsonResponse({ valid: true, checked: 1, headHash: '0xhead1' });
      }
      if (url.includes('/api/v1/audit-logs')) {
        return jsonResponse({ items: [], total: 0, page: 1, pageSize: 25 });
      }
      if (url.includes('/api/v1/sessions')) {
        return jsonResponse({ sessions: [] });
      }
      return jsonResponse({});
    });

    renderSecurityPage();

    expect(screen.getByText('Setup required')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Access & MFA/i }));

    fireEvent.change(screen.getByLabelText('Confirm your password'), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set up authenticator' }));

    expect(
      await screen.findByText(/otpauth:\/\/totp\/CharityChain:admin@charitychain\.org/i)
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Authenticator 6-digit code'), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & enable MFA' }));

    expect(await screen.findByText('Enabled')).toBeInTheDocument();
    expect(
      screen.getByText(/Multi-factor authentication verified and enabled for this session/i)
    ).toBeInTheDocument();
  });
});
