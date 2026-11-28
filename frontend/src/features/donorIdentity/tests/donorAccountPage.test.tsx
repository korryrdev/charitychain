import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app/Providers';
import { StartupGate } from '../../../app/StartupGate';
import { DonorAccountPage } from '../../../pages/donor/DonorAccountPage';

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

describe('DonorAccountPage', () => {
  it('saves consent-versioned public recognition settings and completes in-page 2FA setup', async () => {
    const donorSession = {
      user: {
        id: 'user-1',
        name: 'Aldo Kipyegon',
        email: 'aldo@example.com',
        roles: ['DONOR'],
        twoFactorEnabled: false,
      },
      roles: ['DONOR'],
      permissions: ['donation:read:self'],
    };

    let mfaEnabled = false;

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/users/me')) {
        return jsonResponse({
          user: {
            id: 'user-1',
            name: 'Aldo Kipyegon',
            email: 'aldo@example.com',
            emailVerified: true,
            twoFactorEnabled: mfaEnabled,
          },
        });
      }

      if (url.endsWith('/api/v1/donors/me')) {
        return jsonResponse({
          donor: {
            id: 'prof-1',
            publicAlias: 'Quiet Helper',
            displayNameMode: 'ALIAS',
            publicListed: false,
            showRecognitionTier: false,
            recognitionTier: 'SILVER',
          },
        });
      }

      if (url.endsWith('/api/v1/donor/settings') && init?.method === 'PATCH') {
        return jsonResponse({
          success: true,
          settings: {
            displayMode: 'ALIAS',
            publicAlias: 'Campus Ally 24',
            publicListed: true,
            showRecognitionTier: true,
          },
        });
      }

      if (url.endsWith('/api/v1/public/auth/mfa/enable') && init?.method === 'POST') {
        return jsonResponse({
          totpURI: 'otpauth://totp/CharityChain:aldo@example.com?secret=JBSWY3DPEHPK3PXP',
          backupCodes: ['1111-2222', '3333-4444'],
        });
      }

      if (url.endsWith('/api/v1/public/auth/mfa/verify') && init?.method === 'POST') {
        mfaEnabled = true;
        return jsonResponse({
          authenticated: true,
          user: { ...donorSession.user, twoFactorEnabled: true },
        });
      }

      return jsonResponse({});
    });

    render(
      <AppProviders sessionLoader={async () => donorSession as any}>
        <MemoryRouter initialEntries={['/donor/account?section=identity']}>
          <StartupGate>
            <DonorAccountPage />
          </StartupGate>
        </MemoryRouter>
      </AppProviders>
    );

    expect(await screen.findByText('Public recognition & privacy')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Show my public alias/i));
    fireEvent.change(screen.getByLabelText(/^Public alias/i), {
      target: { value: 'Campus Ally 24' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm & save recognition preferences' })
    );

    expect(
      await screen.findByText('Public recognition preferences saved with consent record.')
    ).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/donor\/settings$/),
      expect.objectContaining({ method: 'PATCH' })
    );

    fireEvent.click(screen.getByRole('button', { name: /Security/i }));

    fireEvent.change(await screen.findByLabelText('Confirm your current password'), {
      target: { value: 'StrongPassword123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set up authenticator app' }));

    expect(await screen.findByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument();
    expect(screen.getByText(/1111-2222/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Authenticator 6-digit code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & enable 2FA' }));

    await waitFor(() =>
      expect(
        screen.getByText('Two-factor authentication is now verified and active on your account.')
      ).toBeInTheDocument()
    );
  });
});
