import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CircleAlert, CircleCheck, MailCheck } from 'lucide-react';
import { AuthField } from './AuthField';
import { useAuth } from '../hooks/useAuth';
import { useCountdown } from '../hooks/useCountdown';
import { PORTALS } from '../portals';
import { validateEmail } from '../validation/auth.schema';
import { getErrorMessage, getRetryAfterSeconds, isRateLimited } from '../../../services/errorMapper';

export interface CheckEmailViewProps {
  portal: 'student' | 'donor';
}

const sanitizeCode = (value: string) => value.replace(/\D/g, '').slice(0, 6);

export function CheckEmailView({ portal }: CheckEmailViewProps) {
  const config = PORTALS[portal];
  const location = useLocation();
  const stateEmail = (location.state as { email?: string } | null)?.email;
  const { verifyAccount, resendVerification } = useAuth();

  const [email, setEmail] = useState(typeof stateEmail === 'string' ? stateEmail : '');
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const cooldown = useCountdown();

  const submitCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = sanitizeCode(code);
    const validation = validateEmail({ email: normalizedEmail });
    if (validation.email) {
      setError(validation.email);
      return;
    }
    if (normalizedCode.length !== 6) {
      setError('Enter the 6-digit verification code sent to your email.');
      return;
    }

    setVerifying(true);
    setError(null);
    setResent(false);
    try {
      await verifyAccount({ email: normalizedEmail, code: normalizedCode });
      setVerified(true);
    } catch (cause: unknown) {
      const wait = getRetryAfterSeconds(cause);
      if (isRateLimited(cause) && wait !== null) cooldown.start(wait);
      setError(getErrorMessage(cause, 'Verification failed. The code may be incorrect, expired, or already used.'));
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (cooldown.active || pending) return;
    const normalized = email.trim().toLowerCase();
    const validation = validateEmail({ email: normalized });
    if (validation.email) {
      setError(validation.email);
      return;
    }

    setPending(true);
    setError(null);
    setResent(false);
    try {
      await resendVerification(normalized);
      setResent(true);
      cooldown.start(60);
    } catch (cause: unknown) {
      const wait = getRetryAfterSeconds(cause);
      if (isRateLimited(cause) && wait !== null) cooldown.start(wait);
      setError(getErrorMessage(cause, 'Could not resend verification code.'));
    } finally {
      setPending(false);
    }
  };

  if (verified) {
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
          state={{ verified: true, email: email.trim().toLowerCase() }}
        >
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <form className="cc-form" noValidate onSubmit={submitCode}>
      <header className="cc-form__header">
        <p className="cc-eyebrow">{config.kicker}</p>
        <h1>Check your inbox</h1>
        <p>
          {email
            ? `If ${email} can be registered here, we sent a 6-digit verification code to it.`
            : 'Enter your email address and the 6-digit verification code from your email.'}{' '}
          Enter the code below to activate your account before signing in.
        </p>
      </header>

      <div className="cc-form__panel">
        <div className="cc-notice cc-notice--info" role="status">
          <MailCheck size={20} strokeWidth={1.75} aria-hidden="true" />
          <div>
            <strong>Verification code required before sign-in</strong>
            <p>You will not be signed in automatically. Check spam or junk folders if you do not see the code within a minute.</p>
          </div>
        </div>

        {error && (
          <div className="cc-notice cc-notice--danger" role="alert">
            <CircleAlert size={20} strokeWidth={1.75} aria-hidden="true" />
            <div>
              <strong>Verification failed</strong>
              <p>{error}</p>
            </div>
          </div>
        )}

        {resent && (
          <div className="cc-notice cc-notice--success" role="status">
            <MailCheck size={20} strokeWidth={1.75} aria-hidden="true" />
            <div>
              <strong>Verification code requested</strong>
              <p>If that account is waiting for verification, a fresh 6-digit code is on the way.</p>
            </div>
          </div>
        )}

        {!stateEmail && (
          <AuthField
            id="check-email-address"
            label="Email address"
            type="email"
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={config.emailPlaceholder}
            value={email}
            onChange={setEmail}
          />
        )}

        <AuthField
          id="check-email-code"
          label="Verification code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          code
          placeholder="000000"
          hint="Enter the 6-digit code sent to your inbox."
          value={code}
          onChange={(next) => setCode(sanitizeCode(next))}
        />

        <div className="cc-verify-actions">
          <button
            type="submit"
            className="cc-btn cc-btn--primary cc-btn--lg cc-btn--block"
            disabled={verifying || !email.trim()}
            aria-busy={verifying || undefined}
          >
            {verifying && <span className="cc-spinner" aria-hidden="true" />}
            {verifying ? 'Verifying…' : 'Verify email'}
          </button>

          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--lg cc-btn--block"
            disabled={pending || cooldown.active || !email.trim()}
            aria-busy={pending || undefined}
            onClick={handleResend}
          >
            {cooldown.active
              ? `Resend code in ${cooldown.remaining}s`
              : pending
                ? 'Sending…'
                : 'Resend verification code'}
          </button>
        </div>
      </div>

      <p className="cc-form__alt">
        Already verified?{' '}
        <Link className="cc-link" to={config.loginPath}>
          Go to sign in
        </Link>
      </p>
    </form>
  );
}
