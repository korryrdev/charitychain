import { Link } from 'react-router-dom';
import { Calendar, CheckCircle2, Info, ShieldAlert } from 'lucide-react';

export interface GoodsAllowancePolicy {
  version?: number;
  maximumCategories: number;
  maximumTotalUnits: number;
  cooldownDays: number;
  reservationMinutes: number;
}

export interface GoodsAllowanceEligibility {
  eligible: boolean;
  reason?: string | null;
}

export interface GoodsCollectionOverview {
  policy: GoodsAllowancePolicy;
  eligibility: GoodsAllowanceEligibility;
  activeSemester?: {
    code: string;
    name: string;
    academicYear?: string;
  } | null;
  hasFinancialRecord?: boolean;
  student?: {
    registrationNumber?: string;
    academicStatus?: string;
  } | null;
}

export interface AllowanceSummaryProps {
  overview: GoodsCollectionOverview;
}

export function AllowanceSummary({ overview }: AllowanceSummaryProps) {
  const { policy, eligibility, activeSemester } = overview;

  return (
    <section
      aria-labelledby="goods-allowance-heading"
      className={`allowance-summary ${
        eligibility.eligible ? 'allowance-summary--eligible' : 'allowance-summary--ineligible'
      }`}
    >
      <div className="cc-allowance-head">
        <div>
          <p className="section-kicker">Goods allowance</p>
          <h2 id="goods-allowance-heading">
            {eligibility.eligible ? (
              <>
                <CheckCircle2 size={20} strokeWidth={2} aria-hidden="true" />
                <span>You may request a goods collection</span>
              </>
            ) : (
              <>
                <ShieldAlert size={20} strokeWidth={2} aria-hidden="true" />
                <span>Goods collection is not currently available</span>
              </>
            )}
          </h2>
        </div>

        <div className="cc-allowance-badges">
          {policy.version != null && (
            <span className="cc-student-status cc-student-status--neutral">
              Policy v{policy.version}
            </span>
          )}
          {activeSemester?.name ? (
            <span className="cc-student-status cc-student-status--info">
              <Calendar size={13} aria-hidden="true" />
              <span>{activeSemester.name}</span>
            </span>
          ) : (
            <span className="cc-student-status cc-student-status--warning">
              <Info size={13} aria-hidden="true" />
              <span>No active semester set</span>
            </span>
          )}
        </div>
      </div>

      <p className="cc-allowance-reason">
        {eligibility.eligible
          ? 'Your selection is checked again by the clerk against current stock and policy before any reservation is made.'
          : eligibility.reason || 'Current eligibility requirements are not met yet.'}
      </p>

      {!eligibility.eligible && (
        <div className="cc-allowance-actions">
          <Link to="/student/record" className="cc-btn cc-btn--secondary cc-btn--sm">
            View university record
          </Link>
          <Link to="/student/apply" className="cc-btn cc-btn--ghost cc-btn--sm">
            Request financial assistance
          </Link>
        </div>
      )}

      <dl className="cc-allowance-metrics">
        <div>
          <dt>Categories</dt>
          <dd>{policy.maximumCategories} maximum</dd>
        </div>
        <div>
          <dt>Total items</dt>
          <dd>{policy.maximumTotalUnits} maximum</dd>
        </div>
        <div>
          <dt>Collection interval</dt>
          <dd>Every {policy.cooldownDays} days</dd>
        </div>
        <div>
          <dt>Reservation</dt>
          <dd>{policy.reservationMinutes} minutes</dd>
        </div>
      </dl>
    </section>
  );
}
