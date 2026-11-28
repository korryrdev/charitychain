import React from 'react';
import { Money } from '@/components/Money';
import type { Allocation, Channel } from '@/types';
import { ArrowRight, Layers, PieChart } from 'lucide-react';

interface SankeyFlowProps {
  totalAmountMinor: number;
  currency: string;
  channel: Channel;
  receiptCode: string;
  allocations: Allocation[];
}

export const SankeyFlow: React.FC<SankeyFlowProps> = ({
  totalAmountMinor,
  currency,
  channel,
  receiptCode,
  allocations,
}) => {
  const totalAllocated = allocations.reduce((sum, a) => sum + a.amountMinor, 0);
  const remainingInPool = Math.max(0, totalAmountMinor - totalAllocated);
  const percentAllocated = totalAmountMinor > 0 ? Math.round((totalAllocated / totalAmountMinor) * 100) : 0;

  return (
    <div className="cc-sankey-card" aria-label="FIFO fund flow graph">
      <div className="cc-sankey-head">
        <h4 className="cc-section-label">
          <PieChart size={15} aria-hidden="true" />
          <span>Fund Flow Allocation Graph (FIFO Lot Tracking)</span>
        </h4>
        <span className={`cc-status-pill ${percentAllocated >= 100 ? 'cc-status-pill--active' : 'cc-status-pill--info'}`}>
          {allocations.length > 0 ? `${percentAllocated}% Allocated` : '100% in Pool'}
        </span>
      </div>

      <div className="cc-sankey-grid">
        {/* Source Node: Donation Inflow */}
        <div className="cc-sankey-source">
          <span className="cc-sankey-label">
            Inflow Lot · {channel}
          </span>
          <div className="cc-cases-ref">
            {receiptCode}
          </div>
          <Money
            amountMinor={totalAmountMinor}
            currency={currency}
            className="cc-policy-stat__value"
          />
          <span className="cc-sankey-sub">
            Notarized on Polygon Amoy
          </span>
        </div>

        {/* Flow Connector Arrow */}
        <div className="cc-sankey-arrow" aria-hidden="true">
          <ArrowRight size={22} />
        </div>

        {/* Destination Nodes: Student Aid Cases */}
        <div className="cc-sankey-destinations">
          {allocations.map((alloc) => {
            const share = totalAmountMinor > 0 ? Math.round((alloc.amountMinor / totalAmountMinor) * 100) : 0;

            return (
              <div key={alloc.id} className="cc-sankey-case">
                <div className="cc-sankey-case__head">
                  <div className="cc-sankey-case__id">
                    <strong className="cc-cases-ref">{alloc.caseNumber}</strong>
                    <span className="cc-cases-cat">{alloc.caseCategory}</span>
                  </div>
                  <div className="cc-sankey-case__amount">
                    <Money
                      amountMinor={alloc.amountMinor}
                      currency={currency}
                      className="cc-pharmacy-num"
                    />
                    <span className="cc-sankey-share">({share}%)</span>
                  </div>
                </div>

                <div className="cc-donor-progress-wrap">
                  <progress
                    className="cc-donor-progress"
                    max={100}
                    value={share}
                    aria-label={`Share allocated to ${alloc.caseNumber}`}
                  >
                    {share}%
                  </progress>
                </div>
              </div>
            );
          })}

          {/* Remaining Unallocated Balance */}
          {remainingInPool > 0 && (
            <div className="cc-sankey-case cc-sankey-case--pool">
              <div className="cc-sankey-case__head">
                <div className="cc-sankey-case__id">
                  <span className="cc-sankey-pool-label">
                    Active Pool Balance
                  </span>
                  <span className="cc-status-pill cc-status-pill--pending">
                    In Queue
                  </span>
                </div>
                <div className="cc-sankey-case__amount">
                  <Money
                    amountMinor={remainingInPool}
                    currency={currency}
                    className="cc-policy-stat__sub font-bold"
                  />
                  <span className="cc-sankey-share">
                    ({totalAmountMinor > 0 ? Math.round((remainingInPool / totalAmountMinor) * 100) : 0}%)
                  </span>
                </div>
              </div>
              <div className="cc-donor-progress-wrap">
                <progress
                  className="cc-donor-progress"
                  max={100}
                  value={totalAmountMinor > 0 ? Math.round((remainingInPool / totalAmountMinor) * 100) : 0}
                  aria-label="Unallocated pool share"
                >
                  {totalAmountMinor > 0 ? Math.round((remainingInPool / totalAmountMinor) * 100) : 0}%
                </progress>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
export default SankeyFlow;
