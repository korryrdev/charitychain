import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { httpClient } from '../../services/httpClient';

interface PublicDashboardState {
  loading: boolean;
  dashboard: Record<string, any> | null;
  error: string | null;
}

export function publicImpactCards(dashboard: Record<string, any> | null) {
  if (!dashboard) return [];
  return [
    { label: 'Confirmed donations', value: formatKes(dashboard.donations?.total), note: `${dashboard.donations?.count ?? 0} recorded contributions` },
    { label: 'Reconciled support', value: formatKes(dashboard.disbursements?.total), note: `${dashboard.disbursements?.count ?? 0} completed disbursements` },
    { label: 'Available support pool', value: formatKes(dashboard.centralPoolBalance), note: 'Confirmed inflows less reconciled outflows' },
    { label: 'Goods categories', value: String(dashboard.inventory?.length ?? 0), note: 'Categories with confirmed stock' },
  ];
}

function formatKes(value: unknown) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 0,
  }).format(Number(value ?? 0));
}

function usePublicDashboard(): PublicDashboardState {
  const [state, setState] = useState<PublicDashboardState>({
    loading: true,
    dashboard: null,
    error: null,
  });

  useEffect(() => {
    let active = true;
    httpClient
      .get('/public/transparency/dashboard')
      .then((response) => {
        if (active) setState({ loading: false, dashboard: response.dashboard, error: null });
      })
      .catch(() => {
        if (active) {
          setState({
            loading: false,
            dashboard: null,
            error: 'Public reporting is temporarily unavailable.',
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return state;
}

function ImpactPanel({ state }: { state: PublicDashboardState }) {
  const cards = publicImpactCards(state.dashboard);
  return (
    <section className="home-impact" aria-labelledby="impact-title">
      <div className="home-section-heading">
        <div>
          <p className="section-kicker">Public reporting</p>
          <h2 id="impact-title">Confirmed impact, without private data.</h2>
        </div>
        <Link to="/transparency">
          View dashboard <span aria-hidden="true">→</span>
        </Link>
      </div>
      {state.loading && (
        <div className="home-impact__loading" role="status">
          Loading reconciled public figures…
        </div>
      )}
      {state.error && (
        <div className="home-impact__empty">
          {state.error} <Link to="/transparency">Open the transparency dashboard</Link>.
        </div>
      )}
      {cards.length > 0 && (
        <div className="impact-grid">
          {cards.map((card) => (
            <article key={card.label}>
              <p>{card.label}</p>
              <strong>{card.value}</strong>
              <span>{card.note}</span>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

const flows = [
  {
    number: '01',
    title: 'Give through familiar payment rails',
    text: 'Donate through M-Pesa, Paybill, or bank channels. Each confirmed payment is recorded against its provider callback.',
  },
  {
    number: '02',
    title: 'Verify genuine need',
    text: 'Student and staff support cases are assessed against approved criteria and protected university records.',
  },
  {
    number: '03',
    title: 'Release with accountability',
    text: 'The committee approval rule, direct settlement, and reconciliation produce an auditable outcome.',
  },
];

export function HomePage() {
  const impact = usePublicDashboard();
  const audit: Array<Record<string, any>> = impact.dashboard?.audit ?? [];

  return (
    <div className="home-page">
      <section className="home-hero">
        <div className="home-hero__copy">
          <p className="section-kicker">University support, made accountable</p>
          <h1>Support that can be followed.</h1>
          <p>
            CharityChain connects donors, students, staff, and university teams through transparent financial and physical-goods support—without putting private lives on public display.
          </p>
          <div className="home-hero__actions">
            <Link className="button" to="/donor/donate">
              Give support <span aria-hidden="true">→</span>
            </Link>
            <Link className="button button--secondary" to="/transparency">
              View public ledger
            </Link>
          </div>
          <dl>
            <div>
              <dt>Fiat channels</dt>
              <dd>M-Pesa · Paybill · Bank</dd>
            </div>
            <div>
              <dt>Approval control</dt>
              <dd>Two of three signatories</dd>
            </div>
            <div>
              <dt>Privacy</dt>
              <dd>Public data is sanitised</dd>
            </div>
          </dl>
        </div>
        <aside className="home-hero__ledger" aria-label="CharityChain accountability overview">
          <div className="ledger-card__header">
            <span className="ledger-card__pulse" aria-hidden="true" />
            Verified support flow
          </div>
          <div className="ledger-card__line">
            <span>Contribution</span>
            <b>Confirmed</b>
          </div>
          <div className="ledger-card__connector" aria-hidden="true" />
          <div className="ledger-card__line">
            <span>Need assessment</span>
            <b>Protected</b>
          </div>
          <div className="ledger-card__connector" aria-hidden="true" />
          <div className="ledger-card__line">
            <span>Committee decision</span>
            <b>2 of 3</b>
          </div>
          <div className="ledger-card__connector" aria-hidden="true" />
          <div className="ledger-card__line ledger-card__line--final">
            <span>Reconciled outcome</span>
            <b>Auditable</b>
          </div>
          <p>Every stage has a defined responsible role and recorded outcome.</p>
        </aside>
      </section>
      <ImpactPanel state={impact} />
      <section className="home-paths">
        <div className="home-section-heading">
          <div>
            <p className="section-kicker">Two ways to contribute</p>
            <h2>One standard of accountability.</h2>
          </div>
        </div>
        <div className="path-grid">
          <article>
            <span className="path-icon">01</span>
            <h3>Donate money</h3>
            <p>
              Use an approved fiat channel. Provider confirmation and reconciliation keep the contribution traceable from central pool to verified support.
            </p>
            <Link to="/auth/register">
              Make a money donation <span aria-hidden="true">→</span>
            </Link>
          </article>
          <article>
            <span className="path-icon">02</span>
            <h3>Donate physical goods</h3>
            <p>
              A clerk records the goods, the donor confirms the record by SMS, and confirmed stock becomes available under controlled collection limits.
            </p>
            <Link to="/donor/goods">
              Donate physical goods <span aria-hidden="true">→</span>
            </Link>
          </article>
        </div>
      </section>
      <section className="home-campaigns">
        <div className="home-section-heading">
          <div>
            <p className="section-kicker">Current campaigns and urgent needs</p>
            <h2>Published only when a need is ready for public support.</h2>
          </div>
          <Link to="/transparency">
            See public reporting <span aria-hidden="true">→</span>
          </Link>
        </div>
        <p>
          Campaigns are shown after the relevant need, governance rule, and disclosure level have been approved. CharityChain does not publish private beneficiary details or unverified fundraising requests.
        </p>
      </section>
      <section className="home-governance">
        <div>
          <p className="section-kicker">Designed to prevent unilateral decisions</p>
          <h2>Support is reviewed before it moves.</h2>
          <p>
            Need is vetted first. Then, authorised committee members review the case. A release only proceeds when the configured two-of-three approval threshold is met.
          </p>
          <Link to="/governance">
            Explore the governance model <span aria-hidden="true">→</span>
          </Link>
        </div>
        <ol>
          {flows.map((flow) => (
            <li key={flow.number}>
              <span>{flow.number}</span>
              <div>
                <h3>{flow.title}</h3>
                <p>{flow.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section className="home-activity">
        <div className="home-section-heading">
          <div>
            <p className="section-kicker">Public audit trail</p>
            <h2>Transparency that respects people.</h2>
          </div>
          <Link to="/transparency">
            See public reporting <span aria-hidden="true">→</span>
          </Link>
        </div>
        <p>
          Public reporting includes reconciled totals, anonymised system activity, goods categories, and donor-recognition preferences. Student identities, records, balances, contacts, and committee deliberations remain protected.
        </p>
        {audit.length > 0 && (
          <div className="activity-summary">
            {audit.slice(0, 3).map((item) => (
              <span key={`${item.action}-${item.outcome}`}>
                {item.count} {item.action.toLowerCase().replaceAll('_', ' ')}
              </span>
            ))}
          </div>
        )}
        <div className="activity-tags">
          <span>Reconciled money flows</span>
          <span>Confirmed goods records</span>
          <span>Privacy-safe reporting</span>
        </div>
      </section>
      <section className="home-closing">
        <p className="section-kicker">Start with confidence</p>
        <h2>Give support. Keep sight of the outcome.</h2>
        <p>
          Whether you contribute money or goods, CharityChain is built so that every confirmed step has a clear purpose and accountable record.
        </p>
        <div className="home-hero__actions">
          <Link className="button" to="/auth/register">
            Create a donor account <span aria-hidden="true">→</span>
          </Link>
          <Link className="button button--secondary" to="/how-it-works">
            See how it works
          </Link>
        </div>
      </section>
    </div>
  );
}
