import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldCheck } from 'lucide-react';
import { clerkOverviewApi, type ClerkBlockchainOverview } from '../../features/clerk/services/clerkOverview.api';
import { inventoryApi } from '../../features/inventory/services/inventory.api';
import { physicalDonationsApi } from '../../features/physicalDonations/services/physicalDonations.api';
import type { GoodsCatalogItem } from '../../features/physicalDonations/components/DonationLineEditor';
import {
  compareReceived,
  type PhysicalDeclaration,
  type Variance,
} from '../../features/physicalDonations/declarations';
import { IncomingDeclarations } from '../../features/clerk/components/IncomingDeclarations';
import { getErrorMessage } from '../../services/errorMapper';

interface DonationLineDraft {
  id: string;
  lineType: 'GOODS' | 'CASH';
  itemId: string;
  quantity: string;
  amount: string;
  /** Set when the line came from a donor's declaration: what they said they would bring. */
  declared?: { index: number; itemName: string; quantity: number; amount: number | null };
}

const blank = (lineType: 'GOODS' | 'CASH' = 'GOODS'): DonationLineDraft => ({
  id: crypto.randomUUID(),
  lineType,
  itemId: '',
  quantity: '1',
  amount: '',
});

const normalizePhone = (value: string) => {
  const digits = value.replace(/[\s+-]/g, '');
  return /^0[17]\d{8}$/.test(digits) ? `254${digits.slice(1)}` : digits;
};

const maskPhone = (value: string) => (value.startsWith('*') ? value : `*******${value.slice(-4)}`);

/** Lines pre-built from a declaration. Counts start blank so the clerk has to count. */
const linesFromDeclaration = (declaration: PhysicalDeclaration): DonationLineDraft[] =>
  declaration.lines.map((line, index) => ({
    id: crypto.randomUUID(),
    lineType: line.lineType,
    itemId: line.itemId ?? '',
    quantity: '',
    amount: '',
    declared: {
      index,
      itemName: line.itemName,
      quantity: line.lineType === 'GOODS' ? Number(line.quantity) : 0,
      amount: line.lineType === 'CASH' ? Number(line.declaredValue ?? 0) : null,
    },
  }));

const varianceText = (variance: Variance, declaredLabel: string): string => {
  switch (variance.kind) {
    case 'match':
      return 'Matches the declaration';
    case 'fewer':
      return `${variance.by.toLocaleString()} fewer than declared (${declaredLabel})`;
    case 'more':
      return `${variance.by.toLocaleString()} more than declared (${declaredLabel})`;
    default:
      return 'Not on the donor’s declaration';
  }
};

interface SentReceipt {
  id: string;
  maskedPhone: string;
}

export function ReceiveDonationPage() {
  const [donorName, setDonorName] = useState('');
  const [donorPhone, setDonorPhone] = useState('');
  const [lines, setLines] = useState<DonationLineDraft[]>([blank()]);
  const [verifying, setVerifying] = useState<PhysicalDeclaration | null>(null);
  const [catalog, setCatalog] = useState<GoodsCatalogItem[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  // A receipt that was created but not yet fully sent. Retrying only finishes the remaining steps,
  // so a flaky connection can never create a second receipt (or hit "already verified").
  const [draft, setDraft] = useState<{ id: string; submitted: boolean; maskedPhone: string } | null>(null);
  const [sent, setSent] = useState<SentReceipt | null>(null);
  const [declarationsRefresh, setDeclarationsRefresh] = useState(0);
  const [blockchain, setBlockchain] = useState<ClerkBlockchainOverview | null>(null);
  const [syncingLive, setSyncingLive] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const syncCatalogAndOverview = useCallback(() => {
    const catalogPromise = physicalDonationsApi
      .goodsCatalog()
      .then((response) => setCatalog(((response as { items?: GoodsCatalogItem[] }).items ?? [])))
      .catch((cause: unknown) => {
        setCatalog([]);
        setCatalogError(getErrorMessage(cause, 'Could not load the goods catalog.'));
      });
    const overviewPromise = clerkOverviewApi
      .overview()
      .then((overview) => setBlockchain(overview?.blockchain ?? null))
      .catch(() => setBlockchain(null));
    return Promise.allSettled([catalogPromise, overviewPromise]);
  }, []);

  const handleRefreshLiveContext = useCallback(() => {
    setSyncingLive(true);
    setCatalogError(null);
    setDeclarationsRefresh((count) => count + 1);
    void syncCatalogAndOverview().finally(() => setSyncingLive(false));
  }, [syncCatalogAndOverview]);

  useEffect(() => {
    let active = true;
    void syncCatalogAndOverview().finally(() => {
      if (active) setSyncingLive(false);
    });
    return () => {
      active = false;
    };
  }, [syncCatalogAndOverview]);

  const sortedCatalog = useMemo(
    () => [...(catalog ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [catalog]
  );

  const update = (id: string, patch: Partial<DonationLineDraft>) =>
    setLines((current) => current.map((line) => (line.id === id ? { ...line, ...patch } : line)));

  const startVerifying = (declaration: PhysicalDeclaration) => {
    setVerifying(declaration);
    setDonorName(declaration.donorName);
    setDonorPhone(declaration.donorPhone);
    setLines(linesFromDeclaration(declaration));
    setMessage(null);
    setSent(null);
    formRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const switchToManual = () => {
    setVerifying(null);
    setDonorName('');
    setDonorPhone('');
    setLines([blank()]);
  };

  const lineVariance = (line: DonationLineDraft): Variance | null => {
    if (!verifying) return null;
    if (line.lineType === 'CASH') {
      return compareReceived(line.declared ? line.declared.amount : null, Number(line.amount));
    }
    return compareReceived(line.declared ? line.declared.quantity : null, Number(line.quantity));
  };

  const notReceived = verifying
    ? verifying.lines.filter((_, index) => !lines.some((line) => line.declared?.index === index))
    : [];
  const hasDifferences =
    notReceived.length > 0 ||
    lines.some((line) => {
      const variance = lineVariance(line);
      return variance !== null && variance.kind !== 'match';
    });

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    let receiptExists = Boolean(draft);
    try {
      let current = draft;
      if (!current) {
        if (lines.some((line) => line.lineType === 'GOODS' && !sortedCatalog.some((item) => item.id === line.itemId))) {
          throw new Error('Choose an item from the catalog for every goods line.');
        }
        const hasGoods = lines.some((line) => line.lineType === 'GOODS');
        const hasCash = lines.some((line) => line.lineType === 'CASH');
        // The donation type follows from its lines, so the two can never contradict each other.
        const kind = hasGoods && hasCash ? 'MIXED' : hasCash ? 'CASH' : 'GOODS';
        const linePayload = lines.map((line) => {
          if (line.lineType === 'CASH') {
            return { lineType: 'CASH', itemName: 'Cash donation', quantity: 1, unit: 'KES', declaredValue: Number(line.amount) };
          }
          const item = sortedCatalog.find((entry) => entry.id === line.itemId);
          return { lineType: 'GOODS', itemName: item?.name ?? '', quantity: Number(line.quantity), unit: item?.unit ?? 'item' };
        });
        // For a verified declaration the donor's name and phone come from the server, so the
        // confirmation can only go to the number the donor gave themselves.
        const { donation } = verifying
          ? await physicalDonationsApi.verifyDeclaration(verifying.id, { kind, lines: linePayload })
          : await inventoryApi.recordPhysicalDonation({
              donorName: donorName.trim(),
              donorPhone: normalizePhone(donorPhone),
              kind,
              lines: linePayload,
            });
        current = { id: String(donation.id), submitted: false, maskedPhone: maskPhone(verifying ? verifying.donorPhone : normalizePhone(donorPhone)) };
        setDraft(current);
        receiptExists = true;
        if (verifying) setDeclarationsRefresh((count) => count + 1);
      }
      if (!current.submitted) {
        await inventoryApi.submitPhysicalDonation(current.id);
        current = { ...current, submitted: true };
        setDraft(current);
      }
      await inventoryApi.requestDonorConfirmation(current.id);
      setFailed(false);
      setMessage(`Receipt ${current.id} was submitted for independent donor confirmation.`);
      setSent({ id: current.id, maskedPhone: current.maskedPhone });
      setDraft(null);
      setVerifying(null);
      setDonorName('');
      setDonorPhone('');
      setLines([blank()]);
    } catch (cause: unknown) {
      setFailed(true);
      setMessage(
        receiptExists
          ? `${getErrorMessage(cause, 'Failed to submit physical donation.')} Your counts are saved. Use “Retry sending” to finish.`
          : getErrorMessage(cause, 'Failed to submit physical donation.')
      );
    } finally {
      setPending(false);
    }
  };

  const noCatalog = catalog !== null && sortedCatalog.length === 0;
  const locked = Boolean(draft);

  return (
    <main className="portal-page clerk-page receive-page">
      <p className="section-kicker">Physical donation intake</p>
      <h1>Record only what was actually received.</h1>
      <p className="portal-page__lead">
        Submitting sends the donor an independent confirmation request. This receipt cannot enter
        inventory or cash reconciliation until the donor confirms it.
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
            <strong>Waiting for the donor to accept</strong>
            <p>
              The confirmation request goes to {sent.maskedPhone}. Nothing enters inventory until they
              accept it, and a rejection means the receipt must be entered again.
            </p>
            <Link to="/clerk/confirmations">Track receipts awaiting confirmation</Link>
          </div>
        </section>
      )}
      {catalogError && <p className="form-error">{catalogError}</p>}

      <div className="receive-layout">
        <form className="clerk-form receive-form" onSubmit={submit} ref={formRef}>
          {verifying && (
            <div className="receive-verifying" role="status">
              <div>
                <strong>Verifying {verifying.referenceCode}</strong>
                <span>
                  Count what the donor actually handed over. Their name and phone come from their own
                  declaration and can&rsquo;t be changed here.
                </span>
              </div>
              {!locked && (
                <button type="button" className="text-button" onClick={switchToManual}>
                  Switch to manual entry
                </button>
              )}
            </div>
          )}
          <div className="receive-live-bar">
            <div className="receive-live-bar__meta">
              <span>
                {catalog === null
                  ? 'Syncing catalog…'
                  : `${catalog.length} approved catalog item${catalog.length === 1 ? '' : 's'}`}
              </span>
              {blockchain && (
                <span
                  className={`clerk-chip${
                    blockchain.enabled && blockchain.contractsConfigured ? ' clerk-chip--ok' : ''
                  }`}
                >
                  <ShieldCheck size={13} aria-hidden="true" style={{ marginRight: '0.3rem' }} />
                  {blockchain.enabled && blockchain.contractsConfigured
                    ? `On-chain ${blockchain.network} (${blockchain.confirmedAnchors} anchored)`
                    : `Local DB ledger (${blockchain.queuedOutbox} outbox queued)`}
                </span>
              )}
            </div>
            <button
              type="button"
              className="secondary-button receive-live-bar__refresh"
              onClick={handleRefreshLiveContext}
              disabled={syncingLive}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {syncingLive ? 'Syncing…' : 'Sync catalog & queue'}
            </button>
          </div>
          <div className="receive-donor">
            <label>
              Donor name
              <input
                value={donorName}
                onChange={(event) => setDonorName(event.target.value)}
                readOnly={Boolean(verifying) || locked}
                required
              />
            </label>
            <label>
              Donor phone
              <input
                value={donorPhone}
                onChange={(event) => setDonorPhone(event.target.value)}
                placeholder="07XX XXX XXX or 2547XXXXXXXX"
                inputMode="tel"
                autoComplete="off"
                readOnly={Boolean(verifying) || locked}
                required
              />
            </label>
          </div>

          <section className="receive-lines" aria-label="Items received">
            {lines.map((line, index) => {
              const variance = lineVariance(line);
              const fromDeclaration = Boolean(line.declared);
              const declaredLabel = line.lineType === 'CASH'
                ? `KES ${(line.declared?.amount ?? 0).toLocaleString()}`
                : String(line.declared?.quantity ?? 0);
              return (
                <article key={line.id} className="receive-line">
                  <select
                    aria-label={`Entry ${index + 1} type`}
                    value={line.lineType}
                    disabled={fromDeclaration || locked}
                    onChange={(event) =>
                      update(line.id, { lineType: event.target.value as 'GOODS' | 'CASH', itemId: '', amount: '' })
                    }
                  >
                    <option value="GOODS">Goods</option>
                    <option value="CASH">Cash</option>
                  </select>
                  {line.lineType === 'GOODS' ? (
                    <>
                      <select
                        aria-label={`Entry ${index + 1} item`}
                        value={line.itemId}
                        onChange={(event) => update(line.id, { itemId: event.target.value })}
                        required
                        disabled={catalog === null || noCatalog || fromDeclaration || locked}
                      >
                        <option value="">
                          {catalog === null
                            ? 'Loading items…'
                            : noCatalog
                              ? 'No items in the catalog yet'
                              : 'Choose an item'}
                        </option>
                        {fromDeclaration && !sortedCatalog.some((item) => item.id === line.itemId) && (
                          <option value={line.itemId} disabled>
                            {line.declared?.itemName} (no longer accepted)
                          </option>
                        )}
                        {sortedCatalog.map((item) => (
                          <option value={item.id} key={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label={`Entry ${index + 1} quantity`}
                        type="number"
                        min="1"
                        inputMode="numeric"
                        value={line.quantity}
                        placeholder={fromDeclaration ? 'Count' : undefined}
                        readOnly={locked}
                        onChange={(event) => update(line.id, { quantity: event.target.value })}
                        required
                      />
                      <span className="muted receive-line__unit">
                        {sortedCatalog.find((item) => item.id === line.itemId)?.unit ?? 'unit'}
                      </span>
                    </>
                  ) : (
                    <input
                      aria-label={`Entry ${index + 1} amount in KES`}
                      type="number"
                      min="1"
                      inputMode="decimal"
                      value={line.amount}
                      onChange={(event) => update(line.id, { amount: event.target.value })}
                      placeholder="Amount KES"
                      readOnly={locked}
                      required
                    />
                  )}
                  {lines.length > 1 && !locked && (
                    <button
                      type="button"
                      className="text-button"
                      aria-label={`Remove entry ${index + 1}`}
                      onClick={() => setLines((current) => current.filter((entry) => entry.id !== line.id))}
                    >
                      Remove
                    </button>
                  )}
                  {verifying && (
                    <p
                      className={`receive-variance receive-variance--${variance?.kind ?? 'pending'}`}
                    >
                      {fromDeclaration && <span>Declared: {declaredLabel}. </span>}
                      {variance ? (
                        <strong>
                          {variance.kind !== 'match' && <AlertTriangle size={14} aria-hidden="true" />}{' '}
                          {varianceText(variance, declaredLabel)}
                        </strong>
                      ) : (
                        <span>Enter what you counted.</span>
                      )}
                    </p>
                  )}
                </article>
              );
            })}
          </section>

          {noCatalog && (
            <p className="muted">
              The goods catalog is empty. Ask an administrator to add the items you receive before
              recording goods.
            </p>
          )}
          {verifying && notReceived.length > 0 && (
            <p className="receive-variance receive-variance--fewer" role="status">
              <AlertTriangle size={14} aria-hidden="true" />{' '}
              <strong>Declared but not received:</strong>{' '}
              {notReceived.map((line) => line.itemName).join(', ')}
            </p>
          )}
          {verifying && hasDifferences && (
            <p className="muted" role="status">
              This differs from the donor&rsquo;s list. That is fine if the counts are right: the donor
              is asked to confirm exactly what you record here, nothing more.
            </p>
          )}
          <div className="receive-actions">
            {!locked && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => setLines((current) => [...current, blank()])}
              >
                Add line
              </button>
            )}
            <button className="primary-button" disabled={pending}>
              {pending ? 'Submitting…' : locked ? 'Retry sending' : 'Submit for donor confirmation'}
            </button>
          </div>
          <p className="receive-blockchain-note">
            Once donor-confirmed and inspected (or bank-matched for cash), entries enter stock and
            queue into the on-chain DonationLedger outbox.
          </p>
        </form>

        <IncomingDeclarations
          activeId={verifying?.id ?? null}
          busy={pending || locked}
          refreshToken={declarationsRefresh}
          onVerify={startVerifying}
        />
      </div>
    </main>
  );
}
