import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Alert } from '../../components/feedback/Alert';
import { DonationStatus } from '../../features/moneyDonations/components/DonationStatus';
import { DonationTimeline } from '../../features/moneyDonations/components/DonationTimeline';
import { moneyDonationsApi } from '../../features/moneyDonations/services/moneyDonations.api';
import { paymentsApi } from '../../features/moneyDonations/services/payments.api';
import { getErrorMessage } from '../../services/errorMapper';

const ACTIVE_STATUSES = new Set([
  'CREATED',
  'PAYMENT_REQUESTED',
  'PROVIDER_PENDING',
  'CONFIRMED',
]);
const PENDING_PAYMENT_STATUSES = new Set(['INITIATED', 'SUBMITTED', 'PENDING']);

const label = (value: string | null | undefined): string =>
  value
    ? value
        .replaceAll('_', ' ')
        .toLowerCase()
        .replace(/\b\w/g, (character: string) => character.toUpperCase())
    : 'Not available';

const dateTime = (value: string | null | undefined): string =>
  value ? new Date(value).toLocaleString() : 'Not recorded yet';

function triggerBlobDownload(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function DetailField({ label: name, children }: { label: string; children: ReactNode }) {
  return (
    <div className="cc-detail-field">
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

interface PaymentAttemptItem {
  id: string;
  provider?: string;
  flow?: string;
  status: string;
  providerRequestId?: string | null;
  responseMessage?: string | null;
  createdAt?: string;
}

interface ReceiptActionState {
  pending: boolean;
  message: string | null;
  error: string | null;
}

export function DonationDetailPage() {
  const { donationId } = useParams();
  const queryClient = useQueryClient();

  const [copiedTracking, setCopiedTracking] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [receiptAction, setReceiptAction] = useState<ReceiptActionState>({
    pending: false,
    message: null,
    error: null,
  });

  const donationQuery = useQuery<{ donation?: Record<string, any> }>({
    queryKey: ['donor-donation', donationId],
    queryFn: async () =>
      (await moneyDonationsApi.get(donationId as string)) as { donation?: Record<string, any> },
    enabled: Boolean(donationId),
    refetchOnWindowFocus: true,
    refetchInterval: (q) => {
      const status = q.state.data?.donation?.status;
      return status && ACTIVE_STATUSES.has(status) ? 15_000 : false;
    },
  });

  const donation = donationQuery.data?.donation ?? null;

  const paymentHistoryQuery = useQuery<{ items?: PaymentAttemptItem[] }>({
    queryKey: ['donor-donation-payments', donationId],
    queryFn: async () =>
      (await paymentsApi.listForDonation(donationId as string)) as { items?: PaymentAttemptItem[] },
    enabled: Boolean(donationId && (donation?.channel === 'MPESA_STK' || donation?.channel === 'BANK')),
    refetchOnWindowFocus: true,
    refetchInterval: () =>
      donation?.status && ACTIVE_STATUSES.has(donation.status) ? 15_000 : false,
  });

  const latestPendingAttempt = useMemo(() => {
    const items = paymentHistoryQuery.data?.items ?? [];
    return items.find((item) => PENDING_PAYMENT_STATUSES.has(item.status)) ?? null;
  }, [paymentHistoryQuery.data]);

  const copyTrackingId = async () => {
    if (!donation?.trackingId || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(donation.trackingId);
    setCopiedTracking(true);
    window.setTimeout(() => setCopiedTracking(false), 2000);
  };

  const handleCheckPaymentStatus = async () => {
    if (!donationId) return;
    setCheckingPayment(true);
    setReceiptAction({ pending: false, message: null, error: null });
    try {
      if (latestPendingAttempt) {
        await paymentsApi.refresh(latestPendingAttempt.id);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['donor-donation', donationId] }),
        queryClient.invalidateQueries({ queryKey: ['donor-donation-payments', donationId] }),
        queryClient.invalidateQueries({ queryKey: ['donor-donations-history'] }),
        queryClient.invalidateQueries({ queryKey: ['donor-dashboard'] }),
      ]);
      setReceiptAction({
        pending: false,
        message: 'Payment and donation status synced with the backend.',
        error: null,
      });
    } catch (error: unknown) {
      setReceiptAction({
        pending: false,
        message: null,
        error: getErrorMessage(error, 'Could not refresh payment status yet.'),
      });
    } finally {
      setCheckingPayment(false);
    }
  };

  const download = async () => {
    if (!donationId) return;
    setReceiptAction({ pending: true, message: null, error: null });
    try {
      const { blob, filename } = await moneyDonationsApi.downloadReceiptPdf(
        donationId,
        donation?.receipt?.receiptNumber
      );
      triggerBlobDownload(filename, blob);
      setReceiptAction({
        pending: false,
        message: `Receipt ${donation?.receipt?.receiptNumber ?? filename} (PDF) downloaded.`,
        error: null,
      });
    } catch (error: unknown) {
      setReceiptAction({
        pending: false,
        message: null,
        error: getErrorMessage(error, 'Unable to download receipt PDF.'),
      });
    }
  };

  const verify = async () => {
    if (!donationId) return;
    setReceiptAction({ pending: true, message: null, error: null });
    try {
      const { verification } = await moneyDonationsApi.verifyReceipt(donationId);
      setReceiptAction({
        pending: false,
        message: verification.valid
          ? `Receipt ${verification.receiptNumber} is valid and matches its immutable evidence digest.`
          : null,
        error: verification.valid
          ? null
          : 'This receipt is voided or its evidence does not match.',
      });
    } catch (error: unknown) {
      setReceiptAction({
        pending: false,
        message: null,
        error: getErrorMessage(error, 'Unable to verify receipt.'),
      });
    }
  };

  if (!donationId) {
    return (
      <main className="portal-page donor-page access-workspace">
        <div role="alert" className="cc-notice cc-notice--danger">
          <AlertTriangle size={18} aria-hidden="true" />
          <p>Donation identifier is missing.</p>
        </div>
      </main>
    );
  }

  if (donationQuery.isLoading) {
    return (
      <main className="portal-page donor-page access-workspace">
        <p className="cc-registry-muted" role="status">
          Loading donation details…
        </p>
      </main>
    );
  }

  if (donationQuery.isError || !donation) {
    return (
      <main className="portal-page donor-page access-workspace">
        <Link className="cc-link cc-detail-back" to="/donor/donations">
          <ArrowLeft size={15} aria-hidden="true" />
          <span>Back to contribution records</span>
        </Link>
        <div role="alert" className="cc-notice cc-notice--danger">
          <AlertTriangle size={18} aria-hidden="true" />
          <p>
            {donationQuery.isError
              ? getErrorMessage(donationQuery.error, 'Unable to load donation details.')
              : 'Donation not found.'}
          </p>
        </div>
      </main>
    );
  }

  const receiptNumber: string | undefined = donation.receipt?.receiptNumber;
  const isPending = ACTIVE_STATUSES.has(donation.status);
  const allocations = Array.isArray(donation.allocations) ? donation.allocations : [];

  return (
    <main className="portal-page donor-page access-workspace donation-detail-page cc-donation-detail-page">
      <Link className="cc-link cc-detail-back" to="/donor/donations">
        <ArrowLeft size={15} aria-hidden="true" />
        <span>Back to contribution records</span>
      </Link>

      <header className="cc-access-header cc-detail-hero">
        <div>
          <p className="section-kicker">Donation details</p>
          <h1>Contribution record</h1>
          <p className="cc-policy-lead">
            Private tracking, payment reconciliation timeline, pooled allocation summary, and cryptographic receipt verification.
          </p>
        </div>

        <div className="cc-detail-hero__right">
          <section className="cc-policy-stat cc-policy-stat--primary cc-detail-amount-card" aria-label="Donation amount">
            <span className="cc-policy-stat__label">Contribution amount</span>
            <strong className="cc-policy-stat__value">
              {donation.currency ?? 'KES'} {Number(donation.amount).toLocaleString()}
            </strong>
            <div className="cc-detail-amount-card__status">
              <DonationStatus status={donation.status} />
            </div>
          </section>

          <div className="cc-donor-header-actions">
            {isPending && (
              <button
                type="button"
                className="cc-btn cc-btn--primary cc-btn--sm"
                onClick={() => void handleCheckPaymentStatus()}
                disabled={checkingPayment || donationQuery.isFetching}
              >
                <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
                <span>
                  {checkingPayment
                    ? donation.channel === 'BANK'
                      ? 'Checking Paystack…'
                      : 'Checking M-Pesa…'
                    : latestPendingAttempt
                      ? donation.channel === 'BANK'
                        ? 'Check Paystack status'
                        : 'Check M-Pesa status'
                      : 'Refresh status'}
                </span>
              </button>
            )}
            {receiptNumber && (
              <Link
                to={`/trace?receipt=${encodeURIComponent(receiptNumber)}`}
                className="cc-btn cc-btn--secondary cc-btn--sm"
              >
                <span>Trace on chain</span>
                <ExternalLink size={14} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      </header>

      {(receiptAction.message || receiptAction.error) && (
        <div
          role={receiptAction.error ? 'alert' : 'status'}
          className={`cc-notice ${
            receiptAction.error ? 'cc-notice--danger' : 'cc-notice--success'
          } cc-access-banner`}
        >
          {receiptAction.error ? (
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          )}
          <p>{receiptAction.error ?? receiptAction.message}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss notice"
            onClick={() => setReceiptAction({ pending: false, message: null, error: null })}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <section className="cc-policy-card cc-detail-timeline-card" aria-labelledby="donation-flow-heading">
        <div className="cc-policy-card__head">
          <div>
            <h2 id="donation-flow-heading">Payment &amp; reconciliation status</h2>
            <p className="cc-policy-card__sub">
              {isPending
                ? 'Live status checks every 15 seconds while awaiting provider confirmation or reconciliation.'
                : 'Lifecycle checkpoints recorded from initiation through treasury reconciliation.'}
            </p>
          </div>
        </div>
        <DonationTimeline donation={donation} />
      </section>

      {donation.status === 'FAILED' && (
        <Alert tone="danger" title={donation.failureTitle || 'Payment failed'}>
          {donation.failureReason ||
            'The payment provider rejected or did not complete this transaction.'}
          {donation.failureCode ? ` (Code: ${donation.failureCode})` : ''}
        </Alert>
      )}

      {donation.status === 'REVERSED' && (
        <Alert tone="warning" title="Contribution reversed">
          This payment was reversed. Its allocations have been reversed and any previously issued receipt is voided.
        </Alert>
      )}

      <div className="cc-detail-grid">
        <section className="cc-policy-card">
          <h2>Payment and tracking</h2>
          <dl className="cc-detail-list">
            <DetailField label="Private tracking ID">
              <div className="cc-detail-copy-row">
                <code className="cc-code-tag">{donation.trackingId}</code>
                <button
                  type="button"
                  className="cc-btn cc-btn--ghost cc-btn--sm"
                  onClick={() => void copyTrackingId()}
                >
                  {copiedTracking ? (
                    <>
                      <Check size={14} aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </DetailField>
            <DetailField label="Payment method">{label(donation.channel)}</DetailField>
            <DetailField label="Support purpose">{label(donation.purpose)}</DetailField>
            <DetailField label="Purpose reference">
              {donation.purposeReference ?? 'Central support pool'}
            </DetailField>
            <DetailField label="Provider reference">
              {donation.providerReference ? (
                <code className="cc-code-tag">{donation.providerReference}</code>
              ) : (
                'Awaiting provider reference'
              )}
            </DetailField>
            <DetailField label="Provider receipt">
              {donation.providerReceipt ? (
                <code className="cc-code-tag">{donation.providerReceipt}</code>
              ) : (
                'Awaiting provider receipt'
              )}
            </DetailField>
          </dl>
        </section>

        <section className="cc-policy-card">
          <h2>Recorded events</h2>
          <dl className="cc-detail-list">
            <DetailField label="Donation created">{dateTime(donation.createdAt)}</DetailField>
            <DetailField label="Provider confirmation">
              {dateTime(donation.confirmedAt)}
            </DetailField>
            <DetailField label="Reconciled">{dateTime(donation.reconciledAt)}</DetailField>
            <DetailField label="Reversed">{dateTime(donation.reversedAt)}</DetailField>
          </dl>
        </section>
      </div>

      <div className="cc-detail-grid">
        <section className="cc-policy-card">
          <h2>Allocation and reconciliation</h2>
          <p className="cc-policy-card__sub">
            Funds entering the central pool are allocated into FIFO lots rather than binding individual currency notes to one beneficiary.
          </p>
          {allocations.length > 0 ? (
            <ul className="cc-detail-alloc-list">
              {(allocations as Array<Record<string, any>>).map((allocation) => (
                <li key={allocation.id} className="cc-detail-alloc-item">
                  <div>
                    <strong>{label(allocation.allocationType)}</strong>
                    <span>{allocation.targetReference}</span>
                  </div>
                  <div className="cc-detail-alloc-item__right">
                    <strong>
                      {donation.currency ?? 'KES'} {Number(allocation.amount).toLocaleString()}
                    </strong>
                    <span>{label(allocation.status)}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="cc-donor-empty-inline">
              <p>
                This contribution has not yet been allocated. Allocation begins automatically after confirmed provider payment and reconciliation.
              </p>
            </div>
          )}
        </section>

        <section className="cc-policy-card">
          <h2>Receipt and evidence</h2>
          {donation.receipt ? (
            <>
              <dl className="cc-detail-list">
                <DetailField label="Receipt number">
                  <code className="cc-code-tag">{donation.receipt.receiptNumber}</code>
                </DetailField>
                <DetailField label="Issued">{dateTime(donation.receipt.issuedAt)}</DetailField>
                <DetailField label="Evidence digest">
                  <code className="cc-code-tag">{donation.receipt.evidenceDigest}</code>
                </DetailField>
                <DetailField label="Receipt status">
                  {donation.receipt.voidedAt
                    ? `Voided ${dateTime(donation.receipt.voidedAt)}`
                    : 'Active'}
                </DetailField>
              </dl>
              <div className="cc-detail-receipt-actions">
                <button
                  type="button"
                  className="cc-btn cc-btn--primary cc-btn--sm"
                  disabled={receiptAction.pending}
                  onClick={() => void download()}
                >
                  <Download size={14} aria-hidden="true" />
                  <span>Download receipt</span>
                </button>
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  disabled={receiptAction.pending}
                  onClick={() => void verify()}
                >
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>Verify evidence</span>
                </button>
                {receiptNumber && (
                  <a
                    href={`/api/v1/public/certificate/${encodeURIComponent(receiptNumber)}?format=pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="cc-btn cc-btn--secondary cc-btn--sm"
                  >
                    <FileCheck2 size={14} aria-hidden="true" />
                    <span>PDF certificate</span>
                  </a>
                )}
              </div>
            </>
          ) : (
            <div className="cc-donor-empty-inline">
              <p>
                A receipt becomes available only after this donation is reconciled. Until then, use your private tracking ID above to follow the payment state.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
