import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  ExternalLink,
  HandHeart,
  Package,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Alert } from '../../components/feedback/Alert';
import { DonationForm } from '../../features/moneyDonations/components/DonationForm';
import { DonationStatus } from '../../features/moneyDonations/components/DonationStatus';
import { DonationTimeline } from '../../features/moneyDonations/components/DonationTimeline';
import { useDonation } from '../../features/moneyDonations/hooks/useDonation';

const pendingPaymentStatuses = new Set(['INITIATED', 'SUBMITTED', 'PENDING']);
const pendingDonationStatuses = new Set(['CREATED', 'PAYMENT_REQUESTED', 'PROVIDER_PENDING']);
const automaticStatusChecks = 12;
const statusCheckIntervalMs = 15_000;

function formatFailureDetail(
  payment: Record<string, any> | null | undefined,
  fallbackMessage: string
): string {
  const message = payment?.responseMessage || fallbackMessage;
  return payment?.responseCode ? `${message} (M-Pesa code: ${payment.responseCode})` : message;
}

export function DonateMoneyPage() {
  const queryClient = useQueryClient();
  const donation = useDonation();
  const [secretVisible, setSecretVisible] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [autoChecksUsed, setAutoChecksUsed] = useState(0);

  const paymentId = donation.payment?.id;
  const paymentStatus = donation.payment?.status;
  const donationId = donation.donation?.id;
  const donationStatus = donation.donation?.status;
  const refreshStatus = donation.refreshStatus;

  const isAwaitingSettlement =
    (Boolean(paymentId) && pendingPaymentStatuses.has(paymentStatus)) ||
    (Boolean(donationId) && pendingDonationStatuses.has(donationStatus));

  const autoCheckExhausted = isAwaitingSettlement && autoChecksUsed >= automaticStatusChecks;

  useEffect(() => {
    if (!donationId) return;
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['donor-dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['donor-recent-donations'] }),
      queryClient.invalidateQueries({ queryKey: ['donor-recognition'] }),
    ]);
  }, [donationId, donationStatus, queryClient]);

  useEffect(() => {
    if (!isAwaitingSettlement) return undefined;
    let active = true;
    let timer: number | undefined;
    let checks = 0;
    const scheduleCheck = () => {
      timer = window.setTimeout(async () => {
        await refreshStatus();
        checks += 1;
        if (!active) return;
        setAutoChecksUsed(checks);
        if (checks < automaticStatusChecks) scheduleCheck();
      }, statusCheckIntervalMs);
    };
    scheduleCheck();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isAwaitingSettlement, refreshStatus]);

  const handleCopyTracking = async () => {
    const trackingId = donation.donation?.trackingId;
    if (!trackingId || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(String(trackingId));
    setCopiedTracking(true);
    window.setTimeout(() => setCopiedTracking(false), 2000);
  };

  const handleCopySecret = async () => {
    const secret = donation.trackingSecret;
    if (!secret || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(String(secret));
    setCopiedSecret(true);
    window.setTimeout(() => setCopiedSecret(false), 2000);
  };

  const paymentMessages: Record<string, { tone: string; title: string; message: string }> = {
    PENDING: {
      tone: 'warning',
      title: 'Waiting for M-Pesa confirmation',
      message: 'Confirm the STK prompt on your phone. Status updates automatically every 15 seconds.',
    },
    SUCCEEDED: {
      tone: 'info',
      title: 'Payment confirmed',
      message:
        donation.donation?.status === 'RECONCILED'
          ? 'Your donation has been recorded, cataloged, and credited to your donor dashboard.'
          : 'Your donation is being reconciled and cataloged.',
    },
    FAILED: {
      tone: 'danger',
      title: donation.payment?.failureTitle || 'Payment failed',
      message: formatFailureDetail(donation.payment, 'M-Pesa did not complete the payment.'),
    },
    CANCELLED: {
      tone: 'danger',
      title: donation.payment?.failureTitle || 'Payment cancelled',
      message: formatFailureDetail(donation.payment, 'The STK request was cancelled.'),
    },
  };
  const paymentMessage = donation.payment?.status
    ? paymentMessages[donation.payment.status]
    : undefined;
  const canRetryPayment =
    donation.payment?.status === 'FAILED' ||
    donation.payment?.status === 'CANCELLED' ||
    donation.donation?.status === 'FAILED';

  const resetFlow = () => {
    setAutoChecksUsed(0);
    setSecretVisible(false);
    setCopiedTracking(false);
    setCopiedSecret(false);
    donation.reset();
  };

  if (donation.donation) {
    const channel = donation.donation.channel;
    const receiptNumber = donation.donation.receipt?.receiptNumber;
    const isOfflineReferenceChannel = channel === 'MPESA_PAYBILL' || channel === 'BANK';

    return (
      <main className="portal-page donor-page donation-page access-workspace">
        <header className="cc-access-header">
          <div>
            <p className="section-kicker">Donation request created</p>
            <h1>Your tracking record is ready.</h1>
            <p className="cc-policy-lead">
              Complete the selected provider payment next. CharityChain records your contribution once the provider response is confirmed and reconciled.
            </p>
          </div>
          <div className="cc-donor-header-actions">
            <button
              type="button"
              className="cc-btn cc-btn--secondary cc-btn--sm"
              onClick={resetFlow}
            >
              <Plus size={15} strokeWidth={2} aria-hidden="true" />
              <span>Start another donation</span>
            </button>
          </div>
        </header>

        {donation.error && (
          <Alert tone="danger" title="Payment could not be started">
            {donation.error}
          </Alert>
        )}

        <section className="donation-success-card">
          <header>
            <div>
              <span>Private tracking record</span>
              <div className="cc-donate-tracking-row">
                <h2>{donation.donation.trackingId}</h2>
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  onClick={() => void handleCopyTracking()}
                >
                  {copiedTracking ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  <span>{copiedTracking ? 'Copied' : 'Copy reference'}</span>
                </button>
              </div>
            </div>
            <DonationStatus status={donation.donation.status} />
          </header>

          {paymentMessage && (
            <Alert tone={paymentMessage.tone} title={paymentMessage.title}>
              {paymentMessage.message}
            </Alert>
          )}

          {isOfflineReferenceChannel && pendingDonationStatuses.has(donationStatus) && (
            <Alert
              tone="info"
              title={
                channel === 'MPESA_PAYBILL'
                  ? 'Complete your M-Pesa Paybill transfer'
                  : 'Complete your bank transfer'
              }
            >
              Use <strong>{donation.donation.trackingId}</strong> as your exact Account / Payment Reference when sending{' '}
              <strong>
                {donation.donation.currency || 'KES'} {Number(donation.donation.amount).toLocaleString()}
              </strong>
              . This page checks for provider confirmation automatically.
            </Alert>
          )}

          {receiptNumber && (
            <div className="cc-donate-receipt-banner" role="status">
              <div>
                <span>Verified official receipt</span>
                <strong>{receiptNumber}</strong>
              </div>
              <div className="cc-donate-receipt-banner__actions">
                <Link
                  to={`/trace?receipt=${encodeURIComponent(receiptNumber)}`}
                  className="cc-btn cc-btn--primary cc-btn--sm"
                >
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>Trace on chain</span>
                </Link>
                <a
                  href={`/api/v1/public/certificate/${encodeURIComponent(receiptNumber)}?format=svg`}
                  target="_blank"
                  rel="noreferrer"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                >
                  <span>Certificate</span>
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              </div>
            </div>
          )}

          {isAwaitingSettlement && (
            <div className="cc-donate-status-actions">
              {autoCheckExhausted && (
                <Alert tone="warning" title="Automatic checks paused after 3 minutes">
                  We have not received confirmation from M-Pesa yet. Check again manually below, or open Donation history — open STK prompts are also verified or expired automatically on the server within 5 minutes.
                </Alert>
              )}
              {donation.statusError && (
                <Alert tone="warning" title="Temporary status check notice">
                  {donation.statusError.includes('M-Pesa request failed')
                    ? 'The Safaricom status check service is momentarily delayed. If you have confirmed the STK prompt on your phone, confirmation callbacks will still process automatically.'
                    : donation.statusError}
                </Alert>
              )}
              <div className="cc-donate-status-bar">
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  disabled={donation.checkingStatus}
                  aria-busy={donation.checkingStatus || undefined}
                  onClick={donation.refreshStatus}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{donation.checkingStatus ? 'Checking…' : 'Check payment status'}</span>
                </button>
                <span className="cc-donate-poll-hint">
                  {autoCheckExhausted
                    ? 'Auto-check window ended · Background server check continues up to 5 min.'
                    : `Auto-checking every 15s${autoChecksUsed > 0 ? ` (${autoChecksUsed}/${automaticStatusChecks})` : ''} · Safaricom callbacks settle automatically once confirmed.`}
                </span>
              </div>
            </div>
          )}

          {canRetryPayment && (
            <div className="cc-donate-status-actions">
              <Button type="button" onClick={resetFlow}>
                Try payment again
              </Button>
            </div>
          )}

          <DonationTimeline donation={donation.donation} />

          <div className="donation-success-card__credentials">
            <div>
              <span>Verification secret</span>
              <strong>{secretVisible ? donation.trackingSecret : '••••••••••••••••••••••••••••••••'}</strong>
              <div className="cc-donate-secret-actions">
                <button
                  type="button"
                  className="cc-link-btn"
                  onClick={() => setSecretVisible((current) => !current)}
                >
                  {secretVisible ? 'Hide secret' : 'Reveal secret'}
                </button>
                {secretVisible && donation.trackingSecret && (
                  <button
                    type="button"
                    className="cc-link-btn"
                    onClick={() => void handleCopySecret()}
                  >
                    {copiedSecret ? 'Copied' : 'Copy secret'}
                  </button>
                )}
              </div>
            </div>
            <aside>
              <strong>Keep this private</strong>
              <p>The tracking ID and secret can be used to check this donation without signing in.</p>
            </aside>
          </div>

          <footer>
            <Link className="cc-btn cc-btn--primary cc-btn--sm" to={`/donor/donations/${donation.donation.id}`}>
              Open donation details
            </Link>
            <Link className="cc-btn cc-btn--secondary cc-btn--sm" to="/donor">
              Return to dashboard
            </Link>
          </footer>
        </section>
      </main>
    );
  }

  return (
    <main className="portal-page donor-page donation-page access-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Give online</p>
          <h1>Support students with a traceable contribution.</h1>
          <p className="cc-policy-lead">
            Choose an amount, payment channel, and purpose. Actual payment stays with M-Pesa, Paybill, or your bank—never cryptocurrency.
          </p>
        </div>

        <div className="cc-donor-header-actions">
          <Link to="/donor/goods" className="cc-btn cc-btn--secondary cc-btn--sm">
            <Package size={15} strokeWidth={2} aria-hidden="true" />
            <span>Donate goods</span>
          </Link>
          <Link to="/donor" className="cc-btn cc-btn--secondary cc-btn--sm">
            <HandHeart size={15} strokeWidth={2} aria-hidden="true" />
            <span>Donor dashboard</span>
          </Link>
        </div>
      </header>

      {donation.error && (
        <Alert tone="danger" title="Donation could not be started">
          {donation.error}
        </Alert>
      )}

      <div className="donation-flow">
        <section className="donation-flow__form">
          <DonationForm onSubmit={donation.create} pending={donation.pending} />
        </section>

        <aside className="donation-flow__aside">
          <div className="donation-flow__trust">
            <span>Protected flow</span>
            <strong>Every confirmed contribution receives a private tracking record.</strong>
          </div>
          <p className="section-kicker">What happens next</p>
          <ol>
            <li>
              <span>1</span>
              <div>
                <strong>We create your tracking record</strong>
                <p>It is private and linked to this request.</p>
              </div>
            </li>
            <li>
              <span>2</span>
              <div>
                <strong>You complete provider authorization</strong>
                <p>Confirm the M-Pesa prompt, Paybill payment, or bank transfer.</p>
              </div>
            </li>
            <li>
              <span>3</span>
              <div>
                <strong>The contribution is confirmed</strong>
                <p>Provider evidence is reconciled before any public impact is reported.</p>
              </div>
            </li>
          </ol>
          <div className="donation-flow__note">
            <strong>No crypto. No wallets.</strong>
            <p>
              CharityChain records a tamper-evident audit trail while money moves only through approved fiat channels.
            </p>
          </div>
        </aside>
      </div>
    </main>
  );
}
