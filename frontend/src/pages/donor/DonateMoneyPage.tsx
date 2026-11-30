import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { HandHeart, Package } from 'lucide-react';
import { Alert } from '../../components/feedback/Alert';
import { DonationForm } from '../../features/moneyDonations/components/DonationForm';
import { PaymentConfirmationDialog } from '../../features/moneyDonations/components/PaymentConfirmationDialog';
import { getSettlementState } from '../../features/moneyDonations/paymentSettlement';
import { useDonation } from '../../features/moneyDonations/hooks/useDonation';

const automaticStatusChecks = 12;
const statusCheckIntervalMs = 15_000;

export function DonateMoneyPage() {
  const queryClient = useQueryClient();
  const donation = useDonation();
  const [formKey, setFormKey] = useState(0);
  const [copiedTracking, setCopiedTracking] = useState(false);
  const [autoChecksUsed, setAutoChecksUsed] = useState(0);

  const donationId = donation.donation?.id;
  const donationStatus = donation.donation?.status;
  const refreshStatus = donation.refreshStatus;

  const settlement = donation.donation
    ? getSettlementState(donation.donation, donation.payment, donation.error)
    : null;
  const isAwaitingSettlement = settlement === 'pending';
  const autoCheckExhausted = isAwaitingSettlement && autoChecksUsed >= automaticStatusChecks;

  useEffect(() => {
    if (!donationId) return;
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['donor-dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['donor-recent-donations'] }),
      queryClient.invalidateQueries({ queryKey: ['donor-recognition'] }),
    ]);
  }, [donationId, donationStatus, queryClient]);

  // A different donation starts with a fresh auto-check budget.
  useEffect(() => {
    setAutoChecksUsed(0);
  }, [donationId]);

  // One check per tick. The counter is state (not a variable local to this effect) because
  // refreshStatus changes identity after every refresh, which re-runs this effect; a local
  // counter would restart at zero each time and the cap would never be reached.
  useEffect(() => {
    if (!isAwaitingSettlement || autoChecksUsed >= automaticStatusChecks) return undefined;
    const timer = window.setTimeout(async () => {
      await refreshStatus();
      setAutoChecksUsed((used) => used + 1);
    }, statusCheckIntervalMs);
    return () => window.clearTimeout(timer);
  }, [isAwaitingSettlement, autoChecksUsed, refreshStatus]);

  const handleCopyTracking = async () => {
    const trackingId = donation.donation?.trackingId;
    if (!trackingId || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(String(trackingId));
      setCopiedTracking(true);
      window.setTimeout(() => setCopiedTracking(false), 2000);
    } catch {
      // Clipboard access can be denied; the reference stays visible so it can be copied by hand.
    }
  };

  // Closing the dialog (or choosing "Try again") drops the donation from hook state, which
  // also stops polling and clears the in-memory verification secret. The form keeps what the
  // donor typed after a failure, but starts empty after a success so a second tap on
  // "Continue to payment" cannot quietly create a duplicate donation.
  const closeDialog = () => {
    if (settlement === 'succeeded') setFormKey((key) => key + 1);
    setAutoChecksUsed(0);
    setCopiedTracking(false);
    donation.reset();
  };

  return (
    <main className="portal-page donor-page donation-page access-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Give online</p>
          <h1>Support students with a traceable contribution.</h1>
          <p className="cc-policy-lead">
            Choose an amount and a payment method. Actual payment stays with M-Pesa—never cryptocurrency.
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

      {donation.error && !donation.donation && (
        <Alert tone="danger" title="Donation could not be started">
          {donation.error}
        </Alert>
      )}

      <div className="donation-flow">
        <section className="donation-flow__form">
          <DonationForm key={formKey} onSubmit={donation.create} pending={donation.pending} />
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
                <p>Confirm the M-Pesa prompt or complete your Paybill payment.</p>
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

      {/* Stays closed while the STK request is still being sent (donation.pending) so the donor
          never sees "confirm the prompt" before a prompt actually exists. */}
      <PaymentConfirmationDialog
        open={Boolean(donation.donation) && !donation.pending}
        donation={donation.donation}
        payment={donation.payment}
        error={donation.error}
        checkingStatus={donation.checkingStatus}
        statusError={donation.statusError}
        autoCheckExhausted={autoCheckExhausted}
        copiedTracking={copiedTracking}
        onCheckStatus={() => void donation.refreshStatus()}
        onCopyTracking={() => void handleCopyTracking()}
        onClose={closeDialog}
        onRetry={closeDialog}
      />
    </main>
  );
}
