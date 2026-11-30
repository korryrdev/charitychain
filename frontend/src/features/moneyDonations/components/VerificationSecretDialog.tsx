import { useState } from 'react';
import { Check, Copy, Key } from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/common/Button';
import { getErrorMessage } from '../../../services/errorMapper';
import { moneyDonationsApi } from '../services/moneyDonations.api';

type Phase = 'confirm' | 'working' | 'revealed';

export interface VerificationSecretDialogProps {
  donation: { id: string; trackingId: string };
  onClose: () => void;
  reissue?: (donationId: string) => Promise<Record<string, any>>;
}

/**
 * Reissues a donation's verification secret and shows it exactly once.
 *
 * Mount it only while it is needed (`{target && <VerificationSecretDialog key={target.id} … />}`):
 * unmounting is what discards the secret from memory. It is deliberately kept in component state
 * only, never in the query cache, the URL, or storage.
 */
export function VerificationSecretDialog({
  donation,
  onClose,
  reissue = moneyDonationsApi.reissueVerificationSecret,
}: VerificationSecretDialogProps) {
  const [phase, setPhase] = useState<Phase>('confirm');
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const generate = async () => {
    setPhase('working');
    setError(null);
    try {
      const result = await reissue(donation.id);
      setSecret(String(result.verificationSecret));
      setPhase('revealed');
    } catch (caught: unknown) {
      setError(getErrorMessage(caught, 'Unable to generate a new verification secret.'));
      setPhase('confirm');
    }
  };

  const copy = async () => {
    if (!secret || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be denied; the secret is selectable on screen instead.
    }
  };

  const busy = phase === 'working';

  return (
    <Modal
      open
      title="New verification secret"
      // The request is in flight or the secret is on screen: a stray click must not drop it.
      closeOnBackdrop={false}
      onClose={busy ? undefined : onClose}
    >
      <div className="verification-secret-dialog">
        <p>
          Donation <code className="cc-code-tag">{donation.trackingId}</code>
        </p>

        {phase !== 'revealed' && (
          <>
            <Alert tone="warning" title="The current secret will stop working">
              Generating a new secret immediately invalidates the old one. Anyone using the old
              secret to look up this donation will no longer be able to.
            </Alert>
            {error && (
              <Alert tone="danger" title="Could not generate a new secret">
                {error}
              </Alert>
            )}
            <footer className="verification-secret-dialog__footer">
              <button
                type="button"
                className="cc-btn cc-btn--secondary cc-btn--sm"
                disabled={busy}
                onClick={onClose}
              >
                Cancel
              </button>
              <Button type="button" loading={busy} onClick={() => void generate()}>
                <Key size={14} aria-hidden="true" />
                <span>Generate new secret</span>
              </Button>
            </footer>
          </>
        )}

        {phase === 'revealed' && secret && (
          <>
            <div className="verification-secret-dialog__value-row">
              <code className="cc-code-tag verification-secret-dialog__value">{secret}</code>
              <button
                type="button"
                className="cc-btn cc-btn--secondary cc-btn--sm"
                onClick={() => void copy()}
              >
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                <span>{copied ? 'Copied' : 'Copy secret'}</span>
              </button>
            </div>
            <Alert tone="info" title="Shown only once">
              Copy it somewhere safe now. We cannot show it again, but you can always generate another.
              Anyone with this tracking ID and secret can view the donation without signing in, so
              keep it private.
            </Alert>
            <footer className="verification-secret-dialog__footer">
              <Button type="button" onClick={onClose}>
                Done
              </Button>
            </footer>
          </>
        )}
      </div>
    </Modal>
  );
}
