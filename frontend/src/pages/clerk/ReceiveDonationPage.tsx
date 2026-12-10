import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Lock, ShieldAlert, XCircle } from 'lucide-react';
import { ClerkLiveStatusBar } from '../../features/clerk/components/ClerkLiveStatusBar';
import { notifyClerkTasksChanged } from '../../features/clerk/hooks/useClerkTaskBadges';
import { clerkOverviewApi, type ClerkBlockchainOverview } from '../../features/clerk/services/clerkOverview.api';
import { inventoryApi } from '../../features/inventory/services/inventory.api';
import { physicalDonationsApi } from '../../features/physicalDonations/services/physicalDonations.api';
import type {
  PhysicalDeclaration,
  RejectDeclarationResponse,
} from '../../features/physicalDonations/declarations';
import { IncomingDeclarations } from '../../features/clerk/components/IncomingDeclarations';
import { getErrorMessage } from '../../services/errorMapper';

const maskPhone = (value: string) => (value.startsWith('*') ? value : `*******${value.slice(-4)}`);

interface SentReceipt {
  id: string;
  referenceCode: string;
  maskedPhone: string;
}

interface RejectedEscalation {
  declarationId: string;
  referenceCode: string;
  donorName: string;
  reason: string;
}

export function ReceiveDonationPage() {
  const [selectedDeclaration, setSelectedDeclaration] = useState<PhysicalDeclaration | null>(null);
  const [queueCount, setQueueCount] = useState<number | null>(null);
  const [queueTab, setQueueTab] = useState<'OPEN' | 'REJECTED'>('OPEN');
  const [rejectingMode, setRejectingMode] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [lastEscalated, setLastEscalated] = useState<RejectedEscalation | null>(null);

  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [draft, setDraft] = useState<{
    id: string;
    referenceCode: string;
    submitted: boolean;
    maskedPhone: string;
  } | null>(null);
  const [sent, setSent] = useState<SentReceipt | null>(null);
  const [declarationsRefresh, setDeclarationsRefresh] = useState(0);
  const [blockchain, setBlockchain] = useState<ClerkBlockchainOverview | null>(null);
  const [syncingLive, setSyncingLive] = useState(false);
  const workspaceRef = useRef<HTMLDivElement>(null);

  const syncOverview = useCallback(() => {
    return clerkOverviewApi
      .overview()
      .then((overview) => setBlockchain(overview?.blockchain ?? null))
      .catch(() => setBlockchain(null));
  }, []);

  const handleRefreshLiveContext = useCallback(() => {
    setSyncingLive(true);
    setDeclarationsRefresh((count) => count + 1);
    notifyClerkTasksChanged();
    void syncOverview().finally(() => setSyncingLive(false));
  }, [syncOverview]);

  useEffect(() => {
    let active = true;
    void syncOverview().finally(() => {
      if (active) setSyncingLive(false);
    });
    return () => {
      active = false;
    };
  }, [syncOverview]);

  const handleDeclarationsLoaded = useCallback(
    (items: PhysicalDeclaration[], tab: 'OPEN' | 'REJECTED', total: number) => {
      setQueueTab(tab);
      setQueueCount(total);
      setSelectedDeclaration((current) => {
        if (current) {
          const matching = items.find((item) => item.id === current.id);
          if (matching) return matching;
        }
        return items[0] ?? null;
      });
    },
    []
  );

  const handleSelectDeclaration = (declaration: PhysicalDeclaration) => {
    setSelectedDeclaration(declaration);
    setRejectingMode(false);
    setRejectionReason('');
    setMessage(null);
    setFailed(false);
    workspaceRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  /** Strict read-only confirmation: submits the donor's exact pledged items without any editing. */
  const handleConfirmExactMatch = async () => {
    if (!selectedDeclaration || selectedDeclaration.status !== 'OPEN') return;
    setPending(true);
    setMessage(null);
    let receiptExists = Boolean(draft);
    try {
      let current = draft;
      if (!current) {
        const { donation } = (await physicalDonationsApi.verifyDeclaration(
          selectedDeclaration.id,
          {}
        )) as { donation: { id: string } };
        current = {
          id: String(donation.id),
          referenceCode: selectedDeclaration.referenceCode,
          submitted: false,
          maskedPhone: maskPhone(selectedDeclaration.donorPhone),
        };
        setDraft(current);
        receiptExists = true;
      }
      if (!current.submitted) {
        await inventoryApi.submitPhysicalDonation(current.id);
        current = { ...current, submitted: true };
        setDraft(current);
      }
      await inventoryApi.requestDonorConfirmation(current.id);
      setFailed(false);
      setMessage(
        `Pledge ${current.referenceCode} confirmed as matching. Receipt ${current.id} was submitted for donor confirmation.`
      );
      setSent({
        id: current.id,
        referenceCode: current.referenceCode,
        maskedPhone: current.maskedPhone,
      });
      setLastEscalated(null);
      setDraft(null);
      setSelectedDeclaration(null);
      setDeclarationsRefresh((count) => count + 1);
      notifyClerkTasksChanged();
    } catch (cause: unknown) {
      setFailed(true);
      setMessage(
        receiptExists
          ? `${getErrorMessage(cause, 'Failed to submit verified pledge.')} The receipt was created — click “Retry sending” to finish.`
          : getErrorMessage(cause, 'Failed to confirm donor pledge.')
      );
    } finally {
      setPending(false);
    }
  };

  /** Rejects a mismatched pledge with a reason and escalates it directly to the Admin Dashboard. */
  const handleRejectDeclaration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedDeclaration || selectedDeclaration.status !== 'OPEN') return;
    const trimmed = rejectionReason.trim();
    if (trimmed.length < 5) {
      setFailed(true);
      setMessage('Enter a clear reason (at least 5 characters) explaining what did not align.');
      return;
    }
    setPending(true);
    setMessage(null);
    try {
      const response = (await physicalDonationsApi.rejectDeclaration(
        selectedDeclaration.id,
        trimmed
      )) as RejectDeclarationResponse;
      const ctx = response.replacementContext;
      setLastEscalated({
        declarationId: ctx.declarationId,
        referenceCode: ctx.referenceCode,
        donorName: ctx.donorName,
        reason: trimmed,
      });
      setSent(null);
      setFailed(false);
      setMessage(
        `Pledge ${ctx.referenceCode} was rejected and escalated to the Admin Dashboard.`
      );
      setSelectedDeclaration(null);
      setRejectingMode(false);
      setRejectionReason('');
      setDeclarationsRefresh((count) => count + 1);
      notifyClerkTasksChanged();
    } catch (cause: unknown) {
      setFailed(true);
      setMessage(getErrorMessage(cause, 'Failed to reject donor pledge.'));
    } finally {
      setPending(false);
    }
  };

  const locked = Boolean(draft);
  const isOpenPledge = selectedDeclaration?.status === 'OPEN';

  return (
    <main className="portal-page clerk-page receive-page">
      <p className="section-kicker">Physical donation intake · Read-only verification</p>
      <h1>Verify donor pledges strictly as read-only.</h1>
      <p className="portal-page__lead">
        Everything a donor pledged in their portal appears below as read-only — clerks cannot edit
        any item, quantity, or donor detail. Confirm and submit only if what the donor brought
        aligns exactly; otherwise reject it with a reason to escalate to the Admin Dashboard.
      </p>

      {message && (
        <p className="clerk-message" role={failed ? 'alert' : 'status'}>
          {message}
        </p>
      )}

      {sent && (
        <section className="receive-result" aria-label="Receipt sent">
          <CheckCircle2 size={20} aria-hidden="true" />
          <div>
            <strong>Pledge {sent.referenceCode} confirmed &amp; queued</strong>
            <p>
              Receipt {sent.id} ({sent.maskedPhone}) was created directly from the donor&apos;s
              pledge and queued for donor confirmation. Nothing enters inventory until confirmed.
            </p>
            <Link to="/clerk/confirmations">Open Confirmations to review status</Link>
          </div>
        </section>
      )}

      {lastEscalated && (
        <section className="receive-escalated" role="status" aria-label="Pledge escalated to admin">
          <ShieldAlert size={20} aria-hidden="true" />
          <div>
            <strong>
              {lastEscalated.referenceCode} rejected &amp; submitted to the Admin Dashboard
            </strong>
            <p>
              Donor: <strong>{lastEscalated.donorName}</strong> · Recorded mismatch reason: &ldquo;
              {lastEscalated.reason}&rdquo;. The donor must submit a corrected pledge if they wish
              to donate different items or quantities.
            </p>
          </div>
        </section>
      )}

      <div className="receive-layout">
        <div className="receive-workspace-pane" ref={workspaceRef}>
          <ClerkLiveStatusBar
            className=""
            summary={
              queueCount === null
                ? 'Syncing donor pledges…'
                : queueTab === 'OPEN'
                  ? `${queueCount} pending donor pledge${queueCount === 1 ? '' : 's'}`
                  : `${queueCount} rejected pledge${queueCount === 1 ? '' : 's'} escalated to Admin`
            }
            blockchain={blockchain}
            syncing={syncingLive}
            onRefresh={handleRefreshLiveContext}
            refreshLabel="Sync pledge queue"
          />

          {selectedDeclaration ? (
            <section
              className={`receive-readonly-card${!isOpenPledge ? ' receive-readonly-card--rejected' : ''}`}
              aria-labelledby="readonly-declaration-heading"
            >
              <header className="receive-readonly-card__head">
                <div>
                  <span
                    className={`receive-readonly-badge${!isOpenPledge ? ' receive-readonly-badge--rejected' : ''}`}
                  >
                    <Lock size={13} aria-hidden="true" />
                    {isOpenPledge
                      ? 'Read-only donor pledge'
                      : 'Rejected pledge · Escalated to Admin'}
                  </span>
                  <h2 id="readonly-declaration-heading">
                    {selectedDeclaration.referenceCode} · {selectedDeclaration.donorName}
                  </h2>
                  <p className="muted">
                    Donor phone: <strong>{selectedDeclaration.donorPhone}</strong> · Kind:{' '}
                    <strong>{selectedDeclaration.kind}</strong> · Pledged{' '}
                    {new Date(selectedDeclaration.createdAt).toLocaleString('en-KE')}
                  </p>
                </div>
              </header>

              {isOpenPledge ? (
                <p className="receive-readonly-notice">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>
                    Read-only record: no editing is permitted. Verify the physical handover against
                    the table below — click <strong>Confirm &amp; Submit</strong> if everything
                    aligns, or <strong>Reject with reason</strong> if anything differs.
                  </span>
                </p>
              ) : (
                <div className="receive-readonly-rejection-box" role="note">
                  <ShieldAlert size={16} aria-hidden="true" />
                  <div>
                    <strong>Rejected &amp; escalated to the Admin Dashboard</strong>
                    <p>
                      Reason: &ldquo;{selectedDeclaration.rejectionReason ?? 'Mismatch recorded'}
                      &rdquo;
                      {selectedDeclaration.rejectedBy?.name
                        ? ` · Rejected by ${selectedDeclaration.rejectedBy.name}`
                        : ''}
                      {selectedDeclaration.rejectedAt
                        ? ` on ${new Date(selectedDeclaration.rejectedAt).toLocaleString('en-KE')}`
                        : ''}
                    </p>
                  </div>
                </div>
              )}

              <div className="table-scroll">
                <table className="receive-readonly-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Pledged Item</th>
                      <th>Pledged Qty / Amount</th>
                      <th>Unit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedDeclaration.lines.map((line, index) => (
                      <tr key={`${selectedDeclaration.id}-${index}`}>
                        <td>{line.lineType}</td>
                        <td>
                          <strong>{line.itemName}</strong>
                        </td>
                        <td>
                          {line.lineType === 'CASH'
                            ? `KES ${Number(line.declaredValue ?? 0).toLocaleString()}`
                            : Number(line.quantity).toLocaleString()}
                        </td>
                        <td>{line.lineType === 'CASH' ? 'KES' : line.unit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {isOpenPledge &&
                (!rejectingMode ? (
                  <div className="receive-readonly-actions">
                    <button
                      type="button"
                      className="primary-button"
                      disabled={pending}
                      onClick={() => void handleConfirmExactMatch()}
                    >
                      <CheckCircle2 size={16} aria-hidden="true" />
                      <span>
                        {pending
                          ? 'Submitting…'
                          : locked
                            ? 'Retry sending'
                            : 'Items & counts align — Confirm & Submit'}
                      </span>
                    </button>
                    {!locked && (
                      <button
                        type="button"
                        className="receive-reject-button"
                        disabled={pending}
                        onClick={() => {
                          setRejectingMode(true);
                          setMessage(null);
                        }}
                      >
                        <XCircle size={16} aria-hidden="true" />
                        <span>Do not align — Reject with reason</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <form className="receive-reject-form" onSubmit={handleRejectDeclaration}>
                    <label>
                      Discrepancy / rejection reason (sent to Admin Dashboard)
                      <textarea
                        rows={3}
                        value={rejectionReason}
                        onChange={(event) => setRejectionReason(event.target.value)}
                        placeholder="Explain clearly what did not align (e.g., Donor pledged 10 bags of maize flour but brought 6 bags)…"
                        required
                        minLength={5}
                      />
                    </label>
                    <div className="receive-readonly-actions">
                      <button type="submit" className="receive-reject-button" disabled={pending}>
                        <ShieldAlert size={16} aria-hidden="true" />
                        <span>{pending ? 'Escalating…' : 'Confirm rejection & notify Admin'}</span>
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={pending}
                        onClick={() => {
                          setRejectingMode(false);
                          setRejectionReason('');
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ))}

              <p className="receive-blockchain-note">
                Confirmed pledges move directly to donor confirmation and inspection (or bank-match
                for cash), then anchor into the on-chain DonationLedger outbox.
              </p>
            </section>
          ) : (
            <section className="receive-readonly-empty" aria-label="No donor pledge selected">
              <ClipboardCheck size={28} aria-hidden="true" />
              <h2>
                {queueTab === 'OPEN'
                  ? 'No pending donor pledges to verify'
                  : 'No rejected pledges on record'}
              </h2>
              <p className="muted">
                {queueTab === 'OPEN'
                  ? 'When a donor submits a physical donation pledge in their portal, it appears here automatically in strict read-only mode so you can confirm or reject it without editing.'
                  : 'Mismatched pledges rejected at the desk will appear here as read-only records alongside the Admin Dashboard.'}
              </p>
            </section>
          )}
        </div>

        <IncomingDeclarations
          activeId={selectedDeclaration?.id ?? null}
          busy={pending || locked}
          refreshToken={declarationsRefresh}
          onSelect={handleSelectDeclaration}
          onLoaded={handleDeclarationsLoaded}
        />
      </div>
    </main>
  );
}
