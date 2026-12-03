import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, CreditCard, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { Alert } from '../../../components/feedback/Alert';
import { Button } from '../../../components/common/Button';
import { getSettlementState } from '../paymentSettlement';

function formatFailureDetail(
  payment: Record<string, any> | null | undefined,
  fallbackMessage: string
): string {
  const message = payment?.responseMessage || fallbackMessage;
  return payment?.responseCode ? `${message} (M-Pesa code: ${payment.responseCode})` : message;
}

export interface PaymentConfirmationDialogProps {
  open: boolean;
  donation: Record<string, any> | null;
  payment: Record<string, any> | null;
  /** Set when the donation record exists but the STK prompt could not be started. */
  error: string | null;
  checkingStatus: boolean;
  statusError: string | null;
  autoCheckExhausted: boolean;
  copiedTracking: boolean;
  onCheckStatus: () => void;
  onSandboxComplete?: (opts: {
    outcome: 'SUCCEEDED' | 'FAILED';
    cardLast4: string;
    cardBrand: string;
  }) => void;
  onCopyTracking: () => void;
  onClose: () => void;
  onRetry: () => void;
}

export function PaymentConfirmationDialog({
  open,
  donation,
  payment,
  error,
  checkingStatus,
  statusError,
  autoCheckExhausted,
  copiedTracking,
  onCheckStatus,
  onSandboxComplete,
  onCopyTracking,
  onClose,
  onRetry,
}: PaymentConfirmationDialogProps) {
  const [selectedTestCard, setSelectedTestCard] = useState<'VISA_4242' | 'MC_5555'>('VISA_4242');

  if (!donation) return null;

  const settlement = getSettlementState(donation, payment, error);
  const isPending = settlement === 'pending';
  const succeeded = settlement === 'succeeded';
  const failed = settlement === 'failed';

  const isPaybill = donation.channel === 'MPESA_PAYBILL';
  const isBankOrCard = donation.channel === 'BANK';
  // Money has left the donor's account but the donation record has not caught up yet.
  const paymentReceived = isPending && payment?.status === 'SUCCEEDED';
  const awaitingPrompt = isPending && !isPaybill && !isBankOrCard && !paymentReceived;
  const fxQuote = payment?.fxQuote as
    | { currency?: string; kesPerUnit?: number; kesAmount?: number; source?: string }
    | undefined;
  const cardDetails =
    selectedTestCard === 'VISA_4242'
      ? { cardBrand: 'VISA', cardLast4: '4242' }
      : { cardBrand: 'MASTERCARD', cardLast4: '5555' };

  const receiptNumber = donation.receipt?.receiptNumber;

  const title = failed
    ? 'Payment did not go through'
    : succeeded
      ? 'Payment confirmed'
      : paymentReceived
        ? 'Payment received'
        : 'Waiting for confirmation';

  return (
    <Modal open={open} title={title} onClose={onClose}>
      <div className="payment-confirmation-dialog">
        <div className="payment-confirmation-dialog__tracking">
          <span>Tracking reference</span>
          <div className="cc-donate-tracking-row">
            <code className="cc-code-tag">{donation.trackingId}</code>
            <button
              type="button"
              className="cc-btn cc-btn--secondary cc-btn--sm"
              onClick={onCopyTracking}
            >
              {copiedTracking ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
              <span>{copiedTracking ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {isPaybill && isPending && (
          <Alert tone="info" title="Complete your M-Pesa Paybill transfer">
            Use <strong>{donation.trackingId}</strong> as your exact Account / Payment Reference when
            sending{' '}
            <strong>
              {donation.currency || 'KES'} {Number(donation.amount).toLocaleString()}
            </strong>
            . This updates automatically once confirmed.
          </Alert>
        )}

        {awaitingPrompt && (
          <Alert tone="warning" title="Confirm the prompt on your phone">
            Enter your M-Pesa PIN on the STK prompt sent to your phone. This checks automatically
            every 15 seconds.
          </Alert>
        )}

        {isBankOrCard && isPending && !paymentReceived && (
          <Alert tone="info" title="Complete international card checkout">
            Contribution:{' '}
            <strong>
              {donation.currency || 'KES'} {Number(donation.amount).toLocaleString()}
            </strong>
            {fxQuote && donation.currency && donation.currency !== 'KES'
              ? ` (≈ KES ${Number(fxQuote.kesAmount || 0).toLocaleString()} at ${fxQuote.kesPerUnit} KES/${donation.currency})`
              : ''}
            .
            {payment?.checkoutUrl
              ? ' Open the Paystack hosted checkout below to enter card details, then verify payment status.'
              : ' Choose a sandbox test card below to simulate global card authorization.'}
          </Alert>
        )}

        {isBankOrCard && isPending && !paymentReceived && payment?.checkoutUrl && (
          <div className="cc-donate-status-actions">
            <a
              href={String(payment.checkoutUrl)}
              target="_blank"
              rel="noreferrer"
              className="cc-btn cc-btn--primary cc-btn--sm"
            >
              <CreditCard size={14} aria-hidden="true" />
              <span>Open Paystack Card Checkout</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>
        )}

        {isBankOrCard && isPending && !paymentReceived && !payment?.checkoutUrl && onSandboxComplete && (
          <div className="cc-donate-sandbox-card">
            <div className="form-field">
              <label htmlFor="sandbox-test-card">Sandbox test card</label>
              <select
                id="sandbox-test-card"
                value={selectedTestCard}
                onChange={(event) =>
                  setSelectedTestCard(event.target.value as 'VISA_4242' | 'MC_5555')
                }
              >
                <option value="VISA_4242">Visa International •••• 4242</option>
                <option value="MC_5555">Mastercard Global •••• 5555</option>
              </select>
            </div>
            <div className="cc-donate-status-actions">
              <button
                type="button"
                className="cc-btn cc-btn--primary cc-btn--sm"
                disabled={checkingStatus}
                onClick={() => onSandboxComplete({ outcome: 'SUCCEEDED', ...cardDetails })}
              >
                <CreditCard size={14} aria-hidden="true" />
                <span>Approve test card payment</span>
              </button>
              <button
                type="button"
                className="cc-btn cc-btn--secondary cc-btn--sm"
                disabled={checkingStatus}
                onClick={() => onSandboxComplete({ outcome: 'FAILED', ...cardDetails })}
              >
                <span>Simulate card declined</span>
              </button>
            </div>
          </div>
        )}

        {paymentReceived && (
          <Alert tone="info" title="Payment received">
            {isBankOrCard
              ? 'Your card payment is confirmed. We are finalising your donation record and receipt.'
              : 'M-Pesa has confirmed your payment. We are finalising your donation record and receipt.'}
          </Alert>
        )}

        {succeeded && (
          <Alert tone="info" title="Thank you for your contribution">
            {donation.status === 'RECONCILED'
              ? 'Your donation has been recorded and credited to your donor dashboard.'
              : 'Your donation is confirmed and is being reconciled.'}
          </Alert>
        )}

        {failed && error && (
          <Alert tone="danger" title="Payment could not be started">
            {error}
          </Alert>
        )}

        {failed && !error && (
          <Alert tone="danger" title={payment?.failureTitle || 'Payment failed'}>
            {formatFailureDetail(payment, 'The payment was not completed.')}
          </Alert>
        )}

        {statusError && (
          <Alert tone="warning" title="Temporary status check notice">
            {statusError.includes('M-Pesa request failed')
              ? 'The Safaricom status check service is momentarily delayed. If you confirmed the STK prompt, it will still process automatically.'
              : statusError}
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

        {isPending && (
          <div className="cc-donate-status-actions">
            {autoCheckExhausted && (
              <Alert tone="warning" title="Still waiting">
                We have not heard from M-Pesa yet. You can check again, or close this and look it up
                later from Donation history.
              </Alert>
            )}
            <button
              type="button"
              className="cc-btn cc-btn--secondary cc-btn--sm"
              disabled={checkingStatus}
              aria-busy={checkingStatus || undefined}
              onClick={onCheckStatus}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>{checkingStatus ? 'Checking…' : 'Check payment status'}</span>
            </button>
          </div>
        )}

        <footer className="payment-confirmation-dialog__footer">
          {failed ? (
            <Button type="button" onClick={onRetry}>
              Try again
            </Button>
          ) : (
            <>
              <Link
                className="cc-btn cc-btn--secondary cc-btn--sm"
                to={`/donor/donations/${donation.id}`}
              >
                Open donation details
              </Link>
              <Button type="button" onClick={onClose}>
                {isPending ? 'Close and check later' : 'Done'}
              </Button>
            </>
          )}
        </footer>
      </div>
    </Modal>
  );
}
