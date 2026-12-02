import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, HandHeart, PackageCheck, Printer, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../features/authentication/hooks/useAuth';
import { PhysicalDonationForm } from '../../features/physicalDonations/components/PhysicalDonationForm';
import { ConfirmationStatus } from '../../features/physicalDonations/components/ConfirmationStatus';
import { physicalDonationsApi } from '../../features/physicalDonations/services/physicalDonations.api';
import type { GoodsCatalogItem } from '../../features/physicalDonations/components/DonationLineEditor';
import type { NormalisedPhysicalDonation } from '../../features/physicalDonations/components/PhysicalDonationForm';
import { getErrorMessage } from '../../services/errorMapper';

type SaveState = 'idle' | 'saving' | 'saved' | 'failed' | 'skipped';

export function DeclareGoodsPage() {
  const { user } = useAuth();
  const [declaration, setDeclaration] = useState<Record<string, any> | null>(null);
  const [catalog, setCatalog] = useState<GoodsCatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saved, setSaved] = useState<{ referenceCode: string; expiresAt: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    physicalDonationsApi
      .goodsCatalog()
      .then((response: any) => {
        if (active) setCatalog(response?.items ?? []);
      })
      .catch(() => {
        if (active) setCatalog([]);
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // The check-in summary stays useful on its own (it can be printed), so a failed save never
  // blocks it: the donor just falls back to showing the printout at the desk.
  const saveDeclaration = async (value: NormalisedPhysicalDonation) => {
    const lines = value.lines as Array<Record<string, any>>;
    if (lines.some((line) => line.type === 'GOODS' && !line.itemId)) {
      setSaveState('skipped');
      return;
    }
    setSaveState('saving');
    setSaveError(null);
    try {
      const { declaration: created } = (await physicalDonationsApi.declare({
        donorName: value.donorName,
        donorPhone: value.donorPhone,
        lines: lines.map((line) =>
          line.type === 'CASH'
            ? { lineType: 'CASH', quantity: 1, declaredValue: line.declaredValue }
            : { lineType: 'GOODS', itemId: line.itemId, quantity: line.quantity }
        ),
      })) as { declaration: { referenceCode: string; expiresAt: string } };
      setSaved({ referenceCode: created.referenceCode, expiresAt: created.expiresAt });
      setSaveState('saved');
    } catch (cause: unknown) {
      setSaveError(getErrorMessage(cause, 'We could not send your list to the clerk desk.'));
      setSaveState('failed');
    }
  };

  const handleDeclared = (value: NormalisedPhysicalDonation) => {
    setDeclaration(value);
    void saveDeclaration(value);
  };

  const startOver = () => {
    setDeclaration(null);
    setSaved(null);
    setSaveError(null);
    setSaveState('idle');
  };

  return (
    <main className="portal-page donor-page access-workspace physical-donation-page cc-physical-page">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Donate goods</p>
          <h1>Bring goods with a clear, confirmed handover.</h1>
          <p className="cc-policy-lead">
            Prepare an item summary before visiting the campus donation desk. This check-in aid does not add stock, create a cash record, or replace the clerk&rsquo;s independent receipt.
          </p>
        </div>

        <div className="cc-donor-header-actions">
          <Link to="/confirm-physical-donation" className="cc-btn cc-btn--secondary cc-btn--sm">
            <PackageCheck size={15} strokeWidth={2} aria-hidden="true" />
            <span>Confirm clerk receipt</span>
          </Link>
          <Link to="/donor/donate" className="cc-btn cc-btn--primary cc-btn--sm">
            <HandHeart size={15} strokeWidth={2} aria-hidden="true" />
            <span>Donate money instead</span>
          </Link>
        </div>
      </header>

      <div className="physical-donation-layout cc-physical-layout">
        <div className="physical-donation-layout__main">
          {!declaration ? (
            <section className="cc-policy-card physical-declaration-card">
              <h2>Prepare your check-in summary</h2>
              <p className="cc-policy-card__sub">
                For monetary gifts, use the M-Pesa STK Push or Paybill route where possible. If physical cash is handed over at the desk, it undergoes the same SMS confirmation and deposit reconciliation controls.
              </p>
              <PhysicalDonationForm
                key={user?.id ?? 'guest'}
                defaultName={user?.name ?? ''}
                onDeclared={handleDeclared}
                catalog={catalog}
                catalogLoading={catalogLoading}
              />
            </section>
          ) : (
            <section className="cc-policy-card physical-summary">
              <ConfirmationStatus status="DRAFT" />
              <h2>Your check-in summary is ready</h2>
              <p className="cc-policy-card__sub">
                Show this summary to the receiving clerk. The clerk will count and record the actual received items independently, then an SMS confirmation token will be sent to{' '}
                <strong>{declaration.donorPhone}</strong>. If anything differs, reject the receipt so it is entered afresh.
              </p>

              {saveState === 'saving' && (
                <p className="cc-policy-card__sub" role="status">
                  Sending your list to the clerk desk…
                </p>
              )}
              {saveState === 'saved' && saved && (
                <div className="physical-reference" role="status">
                  <span>Your reference</span>
                  <code className="cc-code-tag">{saved.referenceCode}</code>
                  <p>
                    The clerk desk can now see this list. Give them this code, or just your name. It stays open until{' '}
                    {new Date(saved.expiresAt).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })}.
                  </p>
                </div>
              )}
              {(saveState === 'failed' || saveState === 'skipped') && (
                <div className="cc-notice cc-notice--warning" role="alert">
                  <ShieldAlert size={18} strokeWidth={2} aria-hidden="true" />
                  <div>
                    <strong>The clerk desk can&rsquo;t see this list yet</strong>
                    <p>
                      {saveState === 'failed'
                        ? `${saveError ?? 'Something went wrong.'} You can still show this printed summary at the desk.`
                        : 'Pick every item from the accepted goods list to share it with the desk. You can still show this printed summary.'}
                    </p>
                    {saveState === 'failed' && (
                      <button
                        className="cc-btn cc-btn--secondary cc-btn--sm"
                        type="button"
                        onClick={() => void saveDeclaration(declaration as NormalisedPhysicalDonation)}
                      >
                        Try again
                      </button>
                    )}
                  </div>
                </div>
              )}

              <dl className="cc-detail-list">
                <div className="cc-detail-field">
                  <dt>Donor name</dt>
                  <dd>{declaration.donorName}</dd>
                </div>
                <div className="cc-detail-field">
                  <dt>SMS confirmation number</dt>
                  <dd>
                    <code className="cc-code-tag">{declaration.donorPhone}</code>
                  </dd>
                </div>
                {(declaration.lines as Array<Record<string, any>>).map((line, index) => (
                  <div className="cc-detail-field" key={`${line.name}-${index}`}>
                    <dt>{line.type === 'CASH' ? `Cash (${line.name || 'Desk cash'})` : line.name}</dt>
                    <dd>
                      {line.type === 'CASH'
                        ? `KES ${Number(line.declaredValue ?? 0).toLocaleString()}`
                        : `${line.quantity} ${line.unit}${Number(line.quantity) === 1 ? '' : 's'}`}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="physical-summary__actions">
                <button
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  type="button"
                  onClick={startOver}
                >
                  {saveState === 'saved' ? 'Declare something else' : 'Edit summary'}
                </button>
                <button
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  type="button"
                  onClick={() => window.print()}
                >
                  <Printer size={15} aria-hidden="true" />
                  <span>Print summary</span>
                </button>
                <Link className="cc-btn cc-btn--primary cc-btn--sm" to="/donor">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>Back to dashboard</span>
                </Link>
              </div>
            </section>
          )}
        </div>

        <aside className="cc-policy-card physical-process" aria-label="Physical donation process">
          <p className="physical-process__eyebrow">How handover works</p>
          <div>
            <span>1</span>
            <strong>Prepare</strong>
            <p>List the items or desk cash you intend to bring.</p>
          </div>
          <div>
            <span>2</span>
            <strong>Clerk records</strong>
            <p>The campus desk counts and records only what was actually received.</p>
          </div>
          <div>
            <span>3</span>
            <strong>You confirm</strong>
            <p>An SMS link lets you approve or reject that exact clerk receipt.</p>
          </div>
          <div>
            <span>4</span>
            <strong>Recognised</strong>
            <p>Only confirmed and inspected goods enter inventory or donor tiers.</p>
          </div>
        </aside>
      </div>

      <aside className="cc-notice cc-notice--warning physical-safety-note">
        <ShieldAlert size={18} strokeWidth={2} aria-hidden="true" />
        <div>
          <strong>Why we confirm first</strong>
          <p>
            Inventory and central records remain unchanged until you confirm the clerk&rsquo;s actual entry. A rejected confirmation cannot be edited into approval; the clerk must issue a new, accurate receipt.
          </p>
        </div>
      </aside>
    </main>
  );
}
