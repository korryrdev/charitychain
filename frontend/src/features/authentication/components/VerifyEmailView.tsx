import { useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { CircleAlert, CircleCheck, ShieldCheck } from 'lucide-react';
import { AuthField } from './AuthField';
import { useAuth } from '../hooks/useAuth';
import { useCountdown } from '../hooks/useCountdown';
import { PORTALS } from '../portals';
import { validateEmail } from '../validation/auth.schema';
import { getErrorMessage, getRetryAfterSeconds, isRateLimited } from '../../../services/errorMapper';

export interface VerifyEmailViewProps {
  portal: 'student' | 'donor';
}

const sanitizeCode = (value: string) => value.replace(/\D/g, '').slice(0, 6);

export function VerifyEmailView({ portal }: VerifyEmailViewProps) {
  const config = PORTALS[portal];
  const { verifyAccount, resendVerification } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const stateEmail = (location.state as { email?: string } | null)?.email;
  const queryEmail = searchParams.get('email')?.trim() ?? '';
  const queryCode = sanitizeCode(searchParams.get('code') ?? '');

  const [values, setValues] = useState({
    email: typeof stateEmail === 'string' && stateEmail.trim() ? stateEmail.trim() : queryEmail,
    code: queryCode,
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);

  const [resendPending, setResendPending] = useState(false);
  const [resendInfo, setResendInfo] = useState<string | null>(null);
  const resendCooldown = useCountdown();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedEmail = values.email.trim().toLowerCase();
    const normalizedCode = sanitizeCode(values.code);
    const emailErrors = validateEmail({ email: normalizedEmail });
    if (Object.keys(emailErrors).length || normalizedCode.length !== 6) {
      setError('Enter your email address and the 6-digit verification code.');
      return;
    }

    setPending(true);
    setError(null);
    setResendInfo(null);
    try {
      await verifyAccount({ email: normalizedEmail, code: normalizedCode });
      setComplete(true);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Verification failed. The code may be incorrect, expired, or already used.'));
    } finally {
      setPending(false);
    }
  };

  const handleResend = async () => {
    const email = values.email.trim().toLowerCase();
    if (!email || resendPending || resendCooldown.active) return;
    setResendPending(true);
    setResendInfo(null);
    setError(null);
    try {
      await resendVerification(email);
      setResendInfo('If your account still needs verification, a fresh 6-digit verification code has been sent to your inbox.');
      resendCooldown.start(60);
    } catch (cause: unknown) {
      const wait = getRetryAfterSeconds(cause);
      if (isRateLimited(cause) && wait !== null) resendCooldown.start(wait);
      setResendInfo(getErrorMessage(cause, 'Could not send a new verification code.'));
    } finally {
      setResendPending(false);
    }
  };

  if (complete) {
    return (
      <div className="cc-form">
        <header className="cc-form__header">
          <p className="cc-eyebrow">{config.kicker}</p>
          <h1>Email verified</h1>
          <p>Your account is now active.</p>
        </header>

        <div className="cc-notice cc-notice--success" role="status">
          <CircleCheck size={20} strokeWidth={1.75} aria-hidden="true" />
          <div>
            <strong>Confirmation complete</strong>
            <p>You can now sign in with your email and password.</p>
          </div>
        </div>

        <Link
          className="cc-btn cc-btn--primary cc-btn--lg cc-btn--block"
          to={config.loginPath}
          state={{ verified: true, email: values.email.trim().toLowerCase() }}
        >
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <form className="cc-form" noValidate onSubmit={submit}>
      <header className="cc-form__header">
        <p className="cc-eyebrow">{config.kicker}</p>
        <h1>Confirm your email</h1>
        <p>Enter the 6-digit verification code sent to your email address to activate your account.</p>
      </header>

      <div className="cc-form__panel">
        {error && (
          <div className="cc-notice cc-notice--danger" role="alert">
            <CircleAlert size={20} strokeWidth={1.75} aria-hidden="true" />
            <div>
              <strong>Verification failed</strong>
              <p>{error}</p>
            </div>
          </div>
        )}

        {resendInfo && (
          <div className="cc-notice cc-notice--info" role="status">
            <ShieldCheck size={20} strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p>{resendInfo}</p>
            </div>
          </div>
        )}

        <AuthField
          id="verify-email"
          label="Email address"
          type="email"
          autoComplete="email"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={config.emailPlaceholder}
          value={values.email}
          onChange={(email) => setValues((current) => ({ ...current, email }))}
        />

        <AuthField
          id="verification-code"
          label="Verification code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          code
          placeholder="000000"
          hint="Enter the 6-digit code from your email."
          value={values.code}
          onChange={(code) => setValues((current) => ({ ...current, code: sanitizeCode(code) }))}
        />

        <div className="cc-verify-actions">
          <button
            type="submit"
            className="cc-btn cc-btn--primary cc-btn--lg cc-btn--block"
            disabled={pending}
            aria-busy={pending || undefined}
          >
            {pending && <span className="cc-spinner" aria-hidden="true" />}
            {pending ? 'Confirming…' : 'Confirm my email'}
          </button>

          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--lg cc-btn--block"
            disabled={resendPending || resendCooldown.active || !values.email.trim()}
            onClick={handleResend}
          >
            {resendCooldown.active
              ? `Resend code in ${resendCooldown.remaining}s`
              : resendPending
                ? 'Sending…'
                : 'Resend verification code'}
          </button>
        </div>
      </div>

      <p className="cc-form__alt">
        <Link className="cc-link" to={config.loginPath}>
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
