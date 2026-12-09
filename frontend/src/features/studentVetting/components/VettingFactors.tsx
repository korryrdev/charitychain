const labels: Record<string, string> = {
  MICRO_PAYMENT: 'Payment pattern',
  MICRO_PAYMENTS: 'Payment pattern',
  EXAM_PERIOD_PAYMENT: 'Exam-period payments',
  EXAM_PERIOD_PAYMENTS: 'Exam-period payments',
  FINANCE_BLOCK: 'Finance clearance history',
  FINANCE_BLOCKS: 'Finance clearance history',
  AID_RELIANCE: 'Government or scholarship support',
  UNMET_BALANCE: 'Current unmet fee balance',
  PREVIOUS_ASSISTANCE: 'Previous support',
  DUPLICATE_APPLICATION: 'Duplicate application check',
};

export interface VettingFactorItem {
  factor: string;
  outcome: string;
  points: number | string;
  maximumPoints: number | string;
  explanation: string;
}

export interface VettingFactorsProps {
  factors?: VettingFactorItem[];
}

export function VettingFactors({ factors = [] }: VettingFactorsProps) {
  if (!factors.length) {
    return (
      <p className="muted">Committee assessment details will appear here once your application has been reviewed.</p>
    );
  }
  return (
    <div className="vetting-factors">
      {factors.map((factor) => (
        <article key={factor.factor} className={`vetting-factor vetting-factor--${String(factor.outcome).toLowerCase()}`}>
          <div>
            <h3>{labels[factor.factor] ?? factor.factor.replaceAll('_', ' ')}</h3>
            <p>{factor.explanation}</p>
          </div>
          <strong>
            {Number(factor.points).toFixed(0)}
            <small>/{Number(factor.maximumPoints).toFixed(0)}</small>
          </strong>
        </article>
      ))}
    </div>
  );
}
