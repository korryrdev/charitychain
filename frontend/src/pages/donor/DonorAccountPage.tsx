import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { PublicProfilePreview } from '../../features/donorIdentity/components/PublicProfilePreview';
import { validatePublicIdentity } from '../../features/donorIdentity/validation/publicIdentity.schema';
import { donorAccountApi } from '../../features/donorIdentity/services/donorAccount.api';
import { donorIdentityApi } from '../../features/donorIdentity/services/donorIdentity.api';
import { authApi, type MfaSetupResult } from '../../features/authentication/services/auth.api';
import { useAuth } from '../../features/authentication/hooks/useAuth';
import { getErrorMessage } from '../../services/errorMapper';

const sections = Object.freeze([
  ['profile', 'Profile', 'Name and email'],
  ['identity', 'Public identity', 'Recognition preferences'],
  ['security', 'Security', 'Authenticator and password'],
  ['close', 'Close account', 'Disable account access'],
] as const);

type DisplayMode = 'ANONYMOUS' | 'ALIAS' | 'NAMED';

interface AccountBundle {
  user: Record<string, any> | null;
  identity: Record<string, any> | null;
  settings?: {
    displayMode?: DisplayMode;
    publicAlias?: string | null;
    publicListed?: boolean;
    showRecognitionTier?: boolean;
  } | null;
}

function extractTotpSecret(totpUri: string | undefined): string | null {
  if (!totpUri) return null;
  try {
    return new URL(totpUri).searchParams.get('secret');
  } catch {
    return null;
  }
}

export function DonorAccountPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { logout, enableMfa, verifyMfa, user: sessionUser } = useAuth();

  const requestedSection = searchParams.get('section');
  const activeSection = sections.some(([key]) => key === requestedSection)
    ? (requestedSection as (typeof sections)[number][0])
    : 'profile';

  const accountQuery = useQuery<AccountBundle>({
    queryKey: ['donor-account-settings'],
    queryFn: async () => {
      const [accountRes, identityRes] = await Promise.all([
        donorAccountApi.mine() as Promise<{ user?: Record<string, any> }>,
        donorIdentityApi.mine() as Promise<{ donor?: Record<string, any> }>,
      ]);
      return {
        user: accountRes.user ?? null,
        identity: identityRes.donor ?? null,
      };
    },
  });

  const user = accountQuery.data?.user ?? null;
  const identity = accountQuery.data?.identity ?? null;

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [aliasDraft, setAliasDraft] = useState<string | null>(null);
  const [displayModeDraft, setDisplayModeDraft] = useState<DisplayMode | null>(null);
  const [showRecognitionTierDraft, setShowRecognitionTierDraft] = useState<boolean | null>(null);
  const [aliasError, setAliasError] = useState<string | null>(null);

  const [pending, setPending] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [mfaPassword, setMfaPassword] = useState('');
  const [mfaSetup, setMfaSetup] = useState<MfaSetupResult | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [closing, setClosing] = useState(false);
  const [closePassword, setClosePassword] = useState('');
  const [confirmation, setConfirmation] = useState('');

  const serverDisplayMode: DisplayMode = !identity?.publicListed
    ? 'ANONYMOUS'
    : identity?.displayNameMode === 'REAL_NAME'
      ? 'NAMED'
      : 'ALIAS';

  const name = nameDraft ?? user?.name ?? '';
  const aliasInput = aliasDraft ?? identity?.publicAlias ?? '';
  const displayMode = displayModeDraft ?? serverDisplayMode;
  const showRecognitionTier =
    showRecognitionTierDraft ?? Boolean(identity?.showRecognitionTier);

  const previewProfile = useMemo(
    () => ({
      publicAlias: aliasInput.trim() || identity?.publicAlias || null,
      displayNameMode: displayMode === 'NAMED' ? 'REAL_NAME' : 'ALIAS',
      publicListed: displayMode !== 'ANONYMOUS',
      showRecognitionTier: displayMode !== 'ANONYMOUS' && showRecognitionTier,
      recognitionTier: identity?.recognitionTier ?? null,
    }),
    [aliasInput, displayMode, identity?.publicAlias, identity?.recognitionTier, showRecognitionTier]
  );

  const selectSection = (section: string) => {
    setBanner(null);
    setSearchParams(section === 'profile' ? {} : { section });
  };

  const refreshAccountAndDashboard = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['donor-account-settings'] }),
      queryClient.invalidateQueries({ queryKey: ['donor-dashboard'] }),
    ]);
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || name.trim().length < 2) {
      setBanner({ type: 'error', text: 'Full name must be at least 2 characters.' });
      return;
    }
    setPending(true);
    setBanner(null);
    try {
      const { user: updated } = (await donorAccountApi.updateProfile(user.id, {
        name: name.trim(),
      })) as { user: Record<string, any> };
      setNameDraft(updated.name);
      await refreshAccountAndDashboard();
      setBanner({ type: 'ok', text: 'Profile details saved.' });
    } catch (cause: unknown) {
      setBanner({ type: 'error', text: getErrorMessage(cause, 'Unable to update profile.') });
    } finally {
      setPending(false);
    }
  };

  const saveIdentity = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAliasError(null);
    setBanner(null);

    const trimmedAlias = aliasInput.trim();
    if (displayMode === 'ALIAS' || trimmedAlias.length > 0) {
      const validation = validatePublicIdentity({ publicAlias: trimmedAlias });
      if (validation.publicAlias) {
        setAliasError(validation.publicAlias);
        return;
      }
    }

    setPending(true);
    try {
      const res = (await donorIdentityApi.updatePortalSettings({
        displayMode,
        publicAlias: trimmedAlias || undefined,
        publicListed: displayMode !== 'ANONYMOUS',
        showRecognitionTier: displayMode !== 'ANONYMOUS' ? showRecognitionTier : false,
      })) as { settings?: { publicAlias?: string } };
      if (res.settings?.publicAlias) {
        setAliasDraft(res.settings.publicAlias);
      }
      setDisplayModeDraft(null);
      setShowRecognitionTierDraft(null);
      await refreshAccountAndDashboard();
      setBanner({
        type: 'ok',
        text:
          displayMode === 'ANONYMOUS'
            ? 'Public recognition withdrawn. Your donor account is anonymous on all public pages.'
            : 'Public recognition preferences saved with consent record.',
      });
    } catch (cause: unknown) {
      setBanner({
        type: 'error',
        text: getErrorMessage(cause, 'Unable to update public identity settings.'),
      });
    } finally {
      setPending(false);
    }
  };

  const beginMfa = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!mfaPassword) return;
    setPending(true);
    setBanner(null);
    try {
      const result = await enableMfa(mfaPassword);
      setMfaPassword('');
      setMfaSetup(result);
      setBanner({
        type: 'ok',
        text: 'Authenticator key generated. Scan or enter the key below, then enter your 6-digit code to finish.',
      });
    } catch (cause: unknown) {
      setBanner({
        type: 'error',
        text: getErrorMessage(cause, 'Unable to start two-factor setup.'),
      });
    } finally {
      setPending(false);
    }
  };

  const completeMfa = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mfaCode.trim().length < 6) {
      setBanner({ type: 'error', text: 'Enter the 6-digit code from your authenticator app.' });
      return;
    }
    setPending(true);
    setBanner(null);
    try {
      await verifyMfa({ code: mfaCode.trim(), trustDevice: false });
      setMfaSetup(null);
      setMfaCode('');
      await refreshAccountAndDashboard();
      setBanner({
        type: 'ok',
        text: 'Two-factor authentication is now verified and active on your account.',
      });
    } catch (cause: unknown) {
      setBanner({
        type: 'error',
        text: getErrorMessage(cause, 'Verification code was not accepted.'),
      });
    } finally {
      setPending(false);
    }
  };

  const handlePasswordChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBanner(null);
    if (newPassword.length < 10) {
      setBanner({ type: 'error', text: 'New password must be at least 10 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setBanner({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }
    setPending(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setBanner({ type: 'ok', text: 'Your password has been updated.' });
    } catch (cause: unknown) {
      setBanner({
        type: 'error',
        text: getErrorMessage(cause, 'Unable to update password.'),
      });
    } finally {
      setPending(false);
    }
  };

  const closeAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (confirmation !== 'DELETE') return;
    setPending(true);
    setBanner(null);
    try {
      await donorAccountApi.closeAccount(closePassword);
      await logout();
      navigate('/', { replace: true });
    } catch (cause: unknown) {
      setBanner({
        type: 'error',
        text: getErrorMessage(cause, 'Unable to close account.'),
      });
      setPending(false);
    }
  };

  if (accountQuery.isLoading) {
    return (
      <main className="portal-page donor-page access-workspace">
        <p className="cc-registry-muted" role="status">
          Loading account settings…
        </p>
      </main>
    );
  }

  const totpSecret = extractTotpSecret(mfaSetup?.totpURI);

  return (
    <main className="portal-page donor-page access-workspace donor-account-page">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Donor account</p>
          <h1>Account and security.</h1>
          <p className="cc-policy-lead">
            Manage your private profile, public recognition privacy, authenticator security, and account access in one place.
          </p>
        </div>

        <div className="cc-donor-header-actions">
          <Link to="/donor/donations" className="cc-btn cc-btn--secondary cc-btn--sm">
            Donation history
          </Link>
          <Link to="/donor" className="cc-btn cc-btn--primary cc-btn--sm">
            Back to dashboard
          </Link>
        </div>
      </header>

      {(banner || accountQuery.isError) && (
        <div
          role={banner?.type === 'error' || accountQuery.isError ? 'alert' : 'status'}
          className={`cc-notice ${
            banner?.type === 'error' || accountQuery.isError
              ? 'cc-notice--danger'
              : 'cc-notice--success'
          } cc-access-banner`}
        >
          {banner?.type === 'error' || accountQuery.isError ? (
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          )}
          <p>
            {banner?.text ??
              getErrorMessage(accountQuery.error, 'Unable to load account settings.')}
          </p>
          {banner && (
            <button
              type="button"
              className="cc-icon-btn cc-access-banner__close"
              aria-label="Dismiss notice"
              onClick={() => setBanner(null)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <div className="donor-settings-layout cc-account-layout">
        <nav className="donor-settings-nav" aria-label="Account settings">
          {sections.map(([key, title, description]) => (
            <button
              key={key}
              type="button"
              className={activeSection === key ? 'is-active' : ''}
              aria-current={activeSection === key ? 'page' : undefined}
              onClick={() => selectSection(key)}
            >
              <strong>{title}</strong>
              <span>{description}</span>
            </button>
          ))}
        </nav>

        <section className="donor-settings-panel">
          {activeSection === 'profile' && (
            <form className="cc-policy-card donor-account-card" onSubmit={saveProfile} noValidate>
              <h2>Profile</h2>
              <p className="cc-policy-card__sub">
                Your legal name and email remain private to this donor account. Public recognition choices are controlled separately.
              </p>

              <div className="cc-account-form-fields">
                <label>
                  <span>Full name</span>
                  <input
                    value={name}
                    onChange={(event) => setNameDraft(event.target.value)}
                    autoComplete="name"
                    minLength={2}
                    required
                  />
                </label>

                <label>
                  <span>Email address</span>
                  <input value={user?.email ?? ''} readOnly aria-readonly="true" />
                </label>
              </div>

              <div className="account-status cc-account-status-row">
                <span>Email verification</span>
                <span
                  className={`cc-status-pill ${
                    user?.emailVerified
                      ? 'cc-status-pill--active'
                      : 'cc-status-pill--pending_verification'
                  }`}
                >
                  <span className="cc-status-pill__dot" aria-hidden="true" />
                  {user?.emailVerified ? 'Verified' : 'Pending verification'}
                </span>
              </div>

              <div className="cc-account-actions">
                <button className="cc-btn cc-btn--primary" type="submit" disabled={pending}>
                  <UserCheck size={15} aria-hidden="true" />
                  <span>{pending ? 'Saving…' : 'Save profile'}</span>
                </button>
              </div>
            </form>
          )}

          {activeSection === 'identity' && (
            <div className="donor-settings-identity">
              <form className="cc-policy-card donor-account-card" onSubmit={saveIdentity} noValidate>
                <h2>Public recognition &amp; privacy</h2>
                <p className="cc-policy-card__sub">
                  Donor visibility is <strong>Anonymous by default</strong>. Preview how you will appear on the public recognition wall before confirming. Contribution amounts and exact donation dates are never displayed publicly.
                </p>

                <fieldset className="cc-identity-modes">
                  <legend>Display mode</legend>

                  <label className={displayMode === 'ANONYMOUS' ? 'is-selected' : ''}>
                    <input
                      type="radio"
                      name="displayMode"
                      value="ANONYMOUS"
                      checked={displayMode === 'ANONYMOUS'}
                      onChange={() => setDisplayModeDraft('ANONYMOUS')}
                    />
                    <span>
                      <strong>Stay anonymous</strong>
                      <small>
                        Opt out of the public recognition wall. Historical audit records remain intact.
                      </small>
                    </span>
                  </label>

                  <label className={displayMode === 'ALIAS' ? 'is-selected' : ''}>
                    <input
                      type="radio"
                      name="displayMode"
                      value="ALIAS"
                      checked={displayMode === 'ALIAS'}
                      onChange={() => setDisplayModeDraft('ALIAS')}
                    />
                    <span>
                      <strong>Show my public alias</strong>
                      <small>
                        Appears using your screened pseudonym without revealing your legal name.
                      </small>
                    </span>
                  </label>

                  <label className={displayMode === 'NAMED' ? 'is-selected' : ''}>
                    <input
                      type="radio"
                      name="displayMode"
                      value="NAMED"
                      checked={displayMode === 'NAMED'}
                      onChange={() => setDisplayModeDraft('NAMED')}
                    />
                    <span>
                      <strong>Show my real name</strong>
                      <small>
                        Displays your account name ({user?.name ?? sessionUser?.name ?? 'Registered donor'}) on public recognition.
                      </small>
                    </span>
                  </label>
                </fieldset>

                <div className="cc-account-form-fields">
                  <label>
                    <span>Public alias</span>
                    <input
                      id="public-alias"
                      value={aliasInput}
                      onChange={(event) => {
                        setAliasDraft(event.target.value);
                        setAliasError(null);
                      }}
                      placeholder="e.g. Campus Ally 24"
                      aria-invalid={Boolean(aliasError) || undefined}
                    />
                    <small className="form-field__hint">
                      Screened automatically for safety and uniqueness across CharityChain.
                    </small>
                    {aliasError && (
                      <small className="form-error" role="alert">
                        {aliasError}
                      </small>
                    )}
                  </label>
                </div>

                <label className="cc-account-checkbox">
                  <input
                    type="checkbox"
                    checked={displayMode !== 'ANONYMOUS' && showRecognitionTier}
                    disabled={displayMode === 'ANONYMOUS'}
                    onChange={(event) => setShowRecognitionTierDraft(event.target.checked)}
                  />
                  <span>Show my recognition tier badge alongside my public entry</span>
                </label>

                <div className="cc-account-actions">
                  <button className="cc-btn cc-btn--primary" type="submit" disabled={pending}>
                    {displayMode === 'ANONYMOUS' ? (
                      <EyeOff size={15} aria-hidden="true" />
                    ) : (
                      <Eye size={15} aria-hidden="true" />
                    )}
                    <span>
                      {pending ? 'Saving preferences…' : 'Confirm & save recognition preferences'}
                    </span>
                  </button>
                </div>
              </form>

              <PublicProfilePreview
                profile={previewProfile}
                userName={user?.name ?? sessionUser?.name}
              />
            </div>
          )}

          {activeSection === 'security' && (
            <div className="cc-account-security-stack">
              <section className="cc-policy-card donor-account-card">
                <div className="cc-policy-card__head">
                  <div>
                    <h2>Two-factor authentication</h2>
                    <p className="cc-policy-card__sub">
                      Protect donation history, receipts, and recognition settings with an authenticator app.
                    </p>
                  </div>
                  <span
                    className={`cc-status-pill ${
                      user?.twoFactorEnabled
                        ? 'cc-status-pill--active'
                        : 'cc-status-pill--pending_verification'
                    }`}
                  >
                    <span className="cc-status-pill__dot" aria-hidden="true" />
                    {user?.twoFactorEnabled ? 'Enabled' : 'Not enabled'}
                  </span>
                </div>

                {!user?.twoFactorEnabled && !mfaSetup && (
                  <form onSubmit={beginMfa} className="cc-account-form-fields" noValidate>
                    <label>
                      <span>Confirm your current password</span>
                      <input
                        type="password"
                        value={mfaPassword}
                        onChange={(event) => setMfaPassword(event.target.value)}
                        autoComplete="current-password"
                        required
                      />
                    </label>
                    <div className="cc-account-actions">
                      <button
                        className="cc-btn cc-btn--secondary"
                        type="submit"
                        disabled={pending || !mfaPassword}
                      >
                        <ShieldCheck size={15} aria-hidden="true" />
                        <span>{pending ? 'Generating key…' : 'Set up authenticator app'}</span>
                      </button>
                    </div>
                  </form>
                )}

                {mfaSetup && !user?.twoFactorEnabled && (
                  <div className="cc-security-mfa-result">
                    <p>
                      Add this key or URI to your authenticator app (Google Authenticator, 1Password, or Authy), store your backup codes safely, then enter the 6-digit code below.
                    </p>
                    {totpSecret && (
                      <div className="cc-mfa-secret-row">
                        <span>Manual setup key:</span>
                        <code className="cc-code-tag">{totpSecret}</code>
                      </div>
                    )}
                    {mfaSetup.totpURI && (
                      <code className="cc-graph-code">{mfaSetup.totpURI}</code>
                    )}
                    {mfaSetup.backupCodes?.length ? (
                      <div className="cc-security-backup-codes">
                        <strong>Backup codes (shown once — save offline)</strong>
                        <pre>{mfaSetup.backupCodes.join('\n')}</pre>
                      </div>
                    ) : null}

                    <form noValidate onSubmit={completeMfa} className="cc-account-form-fields">
                      <label>
                        <span>Authenticator 6-digit code</span>
                        <input
                          id="donor-mfa-verify-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={8}
                          value={mfaCode}
                          onChange={(event) => setMfaCode(event.target.value)}
                          placeholder="123456"
                          required
                        />
                      </label>
                      <div className="cc-account-actions">
                        <button
                          type="submit"
                          className="cc-btn cc-btn--primary"
                          disabled={pending || mfaCode.trim().length < 6}
                        >
                          <ShieldCheck size={15} aria-hidden="true" />
                          <span>{pending ? 'Verifying…' : 'Verify & enable 2FA'}</span>
                        </button>
                        <button
                          type="button"
                          className="cc-btn cc-btn--ghost"
                          onClick={() => {
                            setMfaSetup(null);
                            setMfaCode('');
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </section>

              <form className="cc-policy-card donor-account-card" onSubmit={handlePasswordChange} noValidate>
                <h2>Change password</h2>
                <p className="cc-policy-card__sub">
                  Use a unique passphrase of at least 10 characters. Password reset is also available from the donor sign-in page.
                </p>

                <div className="cc-account-form-fields">
                  <label>
                    <span>Current password</span>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      autoComplete="current-password"
                      required
                    />
                  </label>
                  <label>
                    <span>New password</span>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={10}
                      required
                    />
                  </label>
                  <label>
                    <span>Confirm new password</span>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={10}
                      required
                    />
                  </label>
                </div>

                <div className="cc-account-actions">
                  <button
                    className="cc-btn cc-btn--secondary"
                    type="submit"
                    disabled={pending || !currentPassword || !newPassword}
                  >
                    <KeyRound size={15} aria-hidden="true" />
                    <span>{pending ? 'Updating…' : 'Update password'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {activeSection === 'close' && (
            <section className="cc-policy-card donor-account-card danger-zone">
              <h2>Close donor account</h2>
              <p className="cc-policy-card__sub">
                Closing immediately revokes every active session, disables sign-in, and removes this donor profile from public recognition. Confirmed donation and audit records are retained for reconciliation and legal accountability.
              </p>

              {!closing ? (
                <div className="cc-account-actions">
                  <button
                    type="button"
                    className="cc-btn cc-btn--danger"
                    onClick={() => setClosing(true)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    <span>Close this donor account</span>
                  </button>
                </div>
              ) : (
                <form className="cc-account-form-fields danger-zone__confirm" onSubmit={closeAccount}>
                  <label>
                    <span>Current password</span>
                    <input
                      type="password"
                      value={closePassword}
                      onChange={(event) => setClosePassword(event.target.value)}
                      autoComplete="current-password"
                      required
                    />
                  </label>
                  <label>
                    <span>Type DELETE to confirm</span>
                    <input
                      value={confirmation}
                      onChange={(event) => setConfirmation(event.target.value)}
                      autoComplete="off"
                      required
                    />
                  </label>
                  <div className="cc-account-actions">
                    <button
                      type="submit"
                      className="cc-btn cc-btn--danger"
                      disabled={pending || confirmation !== 'DELETE' || !closePassword}
                    >
                      {pending ? 'Closing account…' : 'Permanently close access'}
                    </button>
                    <button
                      className="cc-btn cc-btn--secondary"
                      type="button"
                      onClick={() => {
                        setClosing(false);
                        setClosePassword('');
                        setConfirmation('');
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
        </section>
      </div>
    </main>
  );
}
