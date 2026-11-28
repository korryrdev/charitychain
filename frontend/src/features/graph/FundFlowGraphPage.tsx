import React, { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Money } from '@/components/Money';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  ExternalLink,
  FileCheck2,
  Inbox,
  Layers,
  Network,
  RefreshCw,
  Search,
  ShieldCheck,
  Table2,
  X,
} from 'lucide-react';
import type { Channel } from '@/types';

export type NodeType = 'INFLOW' | 'POOL' | 'CASE' | 'SIGNATORY' | 'DISBURSEMENT';

export interface GraphNode {
  id: string;
  rawId?: string;
  label: string;
  sublabel: string;
  type: NodeType;
  channel?: Channel;
  amountMinor: number;
  remainingMinor?: number;
  lotCount?: number;
  currency: 'KES' | 'ITM';
  colIndex: number;
  yRatio: number;
  txHash?: string;
  blockNumber?: number;
  alertId?: string;
  alertRule?: string;
  alertText?: string;
  alertSeverity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  metadata?: Record<string, any>;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  amountMinor: number;
  currency: 'KES' | 'ITM';
  label?: string;
  channel?: Channel;
  flagged?: boolean;
}

type RailFilter = 'ALL' | 'MPESA' | 'BANK' | 'IN_KIND';
type ExplorerView = 'graph' | 'table';

const STAGE_LABELS: Record<NodeType, string> = {
  INFLOW: 'Inflow lot',
  POOL: 'Earmark pool',
  CASE: 'Need case',
  SIGNATORY: 'Signatory',
  DISBURSEMENT: 'Payout',
};

const COLUMN_HEADERS = [
  '1. Inflow lots',
  '2. Common pools',
  '3. Need cases',
  '4. Multi-sig approvers',
  '5. Payouts',
] as const;

export const FundFlowGraphPage: React.FC = () => {
  const location = useLocation();
  const inAppWorkspace = location.pathname.startsWith('/app');
  const alertsPath = inAppWorkspace ? '/app/alerts' : '/auditor/forensic-rules';
  const casesPath = inAppWorkspace ? '/app/cases' : '/committee/cases';
  const signingPath = inAppWorkspace ? '/app/signing' : '/committee/signing';
  const disbursementsPath = inAppWorkspace ? '/finance/disbursements' : '/auditor/money';

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [filterChannel, setFilterChannel] = useState<RailFilter>('ALL');
  const [showFlaggedOnly, setShowFlaggedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ExplorerView>('graph');

  const {
    data: liveGraph,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['fund-flow-graph'],
    queryFn: () => api.getFundFlowGraph(),
    refetchInterval: 30000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });

  const graphNodes: GraphNode[] = useMemo(() => {
    if (!liveGraph?.nodes || !Array.isArray(liveGraph.nodes)) return [];
    return liveGraph.nodes.map((n: any) => ({
      ...n,
      amountMinor: Number(n.amountMinor || 0),
      remainingMinor: n.remainingMinor !== undefined ? Number(n.remainingMinor) : undefined,
    }));
  }, [liveGraph]);

  const graphEdges: GraphEdge[] = useMemo(() => {
    if (!liveGraph?.edges || !Array.isArray(liveGraph.edges)) return [];
    return liveGraph.edges.map((e: any) => ({
      ...e,
      amountMinor: Number(e.amountMinor || 0),
    }));
  }, [liveGraph]);

  const filteredNodes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return graphNodes.filter((node) => {
      if (filterChannel !== 'ALL') {
        const channels = Array.isArray(node.metadata?.channels)
          ? (node.metadata.channels as string[])
          : null;
        if (channels && channels.length > 0) {
          if (!channels.includes(filterChannel)) return false;
        } else if (node.channel && node.channel !== filterChannel) {
          return false;
        }
      }
      if (showFlaggedOnly && !node.alertId) {
        return false;
      }
      if (query) {
        const matchLabel = node.label.toLowerCase().includes(query);
        const matchSub = node.sublabel.toLowerCase().includes(query);
        const matchRule = node.alertRule?.toLowerCase().includes(query);
        if (!matchLabel && !matchSub && !matchRule) return false;
      }
      return true;
    });
  }, [graphNodes, filterChannel, showFlaggedOnly, searchQuery]);

  const activeNodeIds = useMemo(() => new Set(filteredNodes.map((n) => n.id)), [filteredNodes]);

  const filteredEdges = useMemo(
    () => graphEdges.filter((edge) => activeNodeIds.has(edge.source) && activeNodeIds.has(edge.target)),
    [graphEdges, activeNodeIds]
  );

  const selectedNode = useMemo(() => {
    if (selectedNodeId) {
      return filteredNodes.find((n) => n.id === selectedNodeId) ?? null;
    }
    return filteredNodes.find((n) => Boolean(n.alertId)) ?? filteredNodes[0] ?? null;
  }, [filteredNodes, selectedNodeId]);

  const hasActiveFilters =
    filterChannel !== 'ALL' || showFlaggedOnly || searchQuery.trim().length > 0;

  const clearFilters = () => {
    setFilterChannel('ALL');
    setShowFlaggedOnly(false);
    setSearchQuery('');
  };

  const width = 1040;
  const height = 560;
  const colX = [100, 310, 520, 730, 940];

  const getNodePos = (node: GraphNode) => ({
    x: colX[Math.min(Math.max(node.colIndex, 0), 4)],
    y: 78 + node.yRatio * (height - 150),
  });

  const summary = liveGraph?.summary;

  return (
    <div className="access-workspace graph-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Audit &amp; traceability</p>
          <h1>Fund flow &amp; allocation graph</h1>
          <p className="cc-policy-lead">
            Live FIFO lot allocation DAG tracing donation inflows, earmarked pools, approved cases, 2-of-3 release signatories, and payouts.
          </p>
        </div>

        <div className="cc-alerts-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{isFetching ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          <Link to={alertsPath} className="cc-btn cc-btn--secondary cc-btn--sm">
            <AlertTriangle size={15} strokeWidth={2} aria-hidden="true" />
            <span>Forensic inbox ({summary?.openAlertsCount ?? 0})</span>
          </Link>
        </div>
      </header>

      <section className="cc-graph-summary" aria-label="Fund flow metrics">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Total intake volume</span>
            <Coins size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            <Money amountMinor={summary?.totalInflowMinor ?? 0} currency="KES" />
          </strong>
          <p className="cc-policy-stat__sub">
            {summary?.totalLotsCount ?? 0} recorded lot(s)
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Allocated to cases</span>
            <Layers size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {summary?.totalAllocationsCount ?? 0}
          </strong>
          <p className="cc-policy-stat__sub">FIFO lot allocations</p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Disbursed payouts</span>
            <CheckCircle2 size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            <Money amountMinor={summary?.totalDisbursedMinor ?? 0} currency="KES" />
          </strong>
          <p className="cc-policy-stat__sub">M-Pesa, bank &amp; pharmacy</p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Active forensic alerts</span>
            <AlertTriangle size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {summary?.openAlertsCount ?? 0}
          </strong>
          <p className="cc-policy-stat__sub">Overlaid on graph nodes</p>
        </article>
      </section>

      <section className="cc-policy-card cc-graph-filter-bar" aria-label="Graph filters">
        <search className="cc-graph-controls">
          <div className="cc-registry-pills" role="group" aria-label="Filter by payment rail">
            {(
              [
                { id: 'ALL', label: 'All rails' },
                { id: 'MPESA', label: 'M-Pesa' },
                { id: 'BANK', label: 'Bank wires' },
                { id: 'IN_KIND', label: 'In-kind items' },
              ] as const
            ).map((rail) => (
              <button
                key={rail.id}
                type="button"
                className={`cc-registry-pill${filterChannel === rail.id ? ' is-active' : ''}`}
                aria-pressed={filterChannel === rail.id}
                onClick={() => setFilterChannel(rail.id)}
              >
                {rail.label}
              </button>
            ))}
          </div>

          <div className="cc-graph-controls__right">
            <button
              type="button"
              className={`cc-registry-pill${showFlaggedOnly ? ' is-active' : ''}`}
              aria-pressed={showFlaggedOnly}
              onClick={() => setShowFlaggedOnly((prev) => !prev)}
            >
              <AlertTriangle size={13} aria-hidden="true" />
              <span>Flagged risks only</span>
            </button>

            <div className="cc-pharmacy-search">
              <Search size={15} aria-hidden="true" />
              <label htmlFor="fund-flow-search" className="cc-sr-only">
                Search nodes, cases, or alerts
              </label>
              <input
                id="fund-flow-search"
                type="search"
                placeholder="Search node, case, or alert"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="cc-registry-pills" role="group" aria-label="Explorer view">
              <button
                type="button"
                className={`cc-registry-pill${viewMode === 'graph' ? ' is-active' : ''}`}
                aria-pressed={viewMode === 'graph'}
                onClick={() => setViewMode('graph')}
              >
                <Network size={13} aria-hidden="true" />
                <span>Graph</span>
              </button>
              <button
                type="button"
                className={`cc-registry-pill${viewMode === 'table' ? ' is-active' : ''}`}
                aria-pressed={viewMode === 'table'}
                onClick={() => setViewMode('table')}
              >
                <Table2 size={13} aria-hidden="true" />
                <span>Table</span>
              </button>
            </div>
          </div>
        </search>
      </section>

      {isLoading ? (
        <section className="cc-policy-card">
          <p className="cc-registry-muted">Loading live fund flow graph…</p>
        </section>
      ) : isError ? (
        <section className="cc-policy-card">
          <div className="cc-notice cc-notice--danger" role="alert">
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
            <p>
              {error instanceof Error
                ? error.message
                : 'Unable to load the live fund flow graph from the backend.'}
            </p>
          </div>
          <div>
            <button
              type="button"
              className="cc-btn cc-btn--secondary cc-btn--sm"
              onClick={() => void refetch()}
            >
              Try again
            </button>
          </div>
        </section>
      ) : (
        <div className="cc-graph-layout">
          <section className="cc-policy-card cc-graph-canvas-card" aria-labelledby="explorer-heading">
            <div className="cc-policy-card__head">
              <div>
                <h2 id="explorer-heading">Live network explorer</h2>
                <p className="cc-policy-card__sub">
                  Select any node to inspect its cryptographic hash, volume, and audit trail.
                </p>
              </div>
              <span className="cc-graph-count">
                {filteredNodes.length} {filteredNodes.length === 1 ? 'node' : 'nodes'} ·{' '}
                {filteredEdges.length} {filteredEdges.length === 1 ? 'flow' : 'flows'}
              </span>
            </div>

            {filteredNodes.length === 0 ? (
              <div className="cc-cases-empty">
                <span className="cc-empty__icon" aria-hidden="true">
                  <Inbox size={22} strokeWidth={1.6} />
                </span>
                <h3>
                  {graphNodes.length === 0
                    ? 'No fund flows recorded yet'
                    : 'No nodes match the current filters'}
                </h3>
                <p>
                  {graphNodes.length === 0
                    ? 'Verified donation lots, earmarked pools, approved student cases, release signatories, and payouts will appear here automatically as live records are created.'
                    : 'Clear the active rail, risk, or search filters to view every node.'}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    className="cc-btn cc-btn--secondary cc-btn--sm"
                    onClick={clearFilters}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : viewMode === 'table' ? (
              <div className="cc-pharmacy-table-wrap">
                <table className="cc-pharmacy-table">
                  <caption className="cc-sr-only">
                    Fund flow ledger nodes and amounts
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Node</th>
                      <th scope="col">Stage</th>
                      <th scope="col">Detail</th>
                      <th scope="col">Volume</th>
                      <th scope="col" className="is-right">
                        Inspect
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredNodes.map((node) => {
                      const isSelected = selectedNode?.id === node.id;
                      return (
                        <tr key={node.id} className={isSelected ? 'cc-graph-row-selected' : undefined}>
                          <td>
                            <strong className="cc-cases-ref">{node.label}</strong>
                          </td>
                          <td>
                            <span className={`cc-graph-stage is-${node.type.toLowerCase()}`}>
                              {STAGE_LABELS[node.type]}
                            </span>
                          </td>
                          <td className="cc-pharmacy-muted">{node.sublabel}</td>
                          <td className="cc-pharmacy-num">
                            <Money amountMinor={node.amountMinor} currency={node.currency} />
                          </td>
                          <td className="is-right">
                            <button
                              type="button"
                              className="cc-btn cc-btn--secondary cc-btn--sm"
                              onClick={() => setSelectedNodeId(node.id)}
                            >
                              {isSelected ? 'Selected' : 'Inspect'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <figure className="cc-graph-figure">
                <div className="cc-graph-scroll">
                  <svg
                    role="group"
                    aria-labelledby="fund-flow-svg-title"
                    viewBox={`0 0 ${width} ${height}`}
                    className="cc-graph-svg"
                  >
                    <title id="fund-flow-svg-title">
                      Live fund flow allocation graph showing {filteredNodes.length} nodes and{' '}
                      {filteredEdges.length} directed flows across inflow lots, pools, cases, signatories, and payouts.
                    </title>
                    <defs>
                      <marker
                        id="cc-arrow"
                        viewBox="0 0 10 10"
                        refX="22"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 0 L 10 5 L 0 10 z" className="cc-svg-arrow" />
                      </marker>
                      <marker
                        id="cc-arrow-flagged"
                        viewBox="0 0 10 10"
                        refX="22"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 0 L 10 5 L 0 10 z" className="cc-svg-arrow is-flagged" />
                      </marker>
                    </defs>

                    {COLUMN_HEADERS.map((header, idx) => (
                      <g key={header}>
                        <line
                          x1={colX[idx]}
                          y1={42}
                          x2={colX[idx]}
                          y2={height - 18}
                          className="cc-svg-guide"
                        />
                        <text
                          x={colX[idx]}
                          y={26}
                          textAnchor="middle"
                          className="cc-svg-col-header"
                        >
                          {header}
                        </text>
                      </g>
                    ))}

                    {filteredEdges.map((edge) => {
                      const sourceNode = graphNodes.find((n) => n.id === edge.source);
                      const targetNode = graphNodes.find((n) => n.id === edge.target);
                      if (!sourceNode || !targetNode) return null;

                      const sPos = getNodePos(sourceNode);
                      const tPos = getNodePos(targetNode);
                      const isConnected =
                        selectedNode?.id === edge.source || selectedNode?.id === edge.target;
                      const dx = (tPos.x - sPos.x) / 2;
                      const pathD = `M ${sPos.x} ${sPos.y} C ${sPos.x + dx} ${sPos.y}, ${tPos.x - dx} ${tPos.y}, ${tPos.x} ${tPos.y}`;

                      return (
                        <path
                          key={edge.id}
                          d={pathD}
                          fill="none"
                          className={`cc-svg-edge${edge.flagged ? ' is-flagged' : isConnected ? ' is-active' : ''}`}
                          markerEnd={edge.flagged ? 'url(#cc-arrow-flagged)' : 'url(#cc-arrow)'}
                        />
                      );
                    })}

                    {filteredNodes.map((node) => {
                      const { x, y } = getNodePos(node);
                      const isSelected = selectedNode?.id === node.id;
                      const isFlagged = Boolean(node.alertId);

                      return (
                        <g
                          key={node.id}
                          role="button"
                          tabIndex={0}
                          aria-label={`${STAGE_LABELS[node.type]} ${node.label}, ${node.sublabel}`}
                          aria-pressed={isSelected}
                          transform={`translate(${x}, ${y})`}
                          className={`cc-svg-node is-${node.type.toLowerCase()}${isSelected ? ' is-selected' : ''}${isFlagged ? ' is-flagged' : ''}`}
                          onClick={() => setSelectedNodeId(node.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              setSelectedNodeId(node.id);
                            } else if (e.key === ' ') {
                              e.preventDefault();
                            }
                          }}
                          onKeyUp={(e) => {
                            if (e.key === ' ') {
                              setSelectedNodeId(node.id);
                            }
                          }}
                        >
                          {isSelected && <circle r="24" className="cc-svg-node__ring" />}
                          {isFlagged && <circle r="22" className="cc-svg-node__flag-ring" />}
                          <circle r="18" className="cc-svg-node__circle" />

                          {node.type === 'INFLOW' && (
                            <Coins x={-8} y={-8} width={16} height={16} className="cc-svg-node__icon" aria-hidden="true" />
                          )}
                          {node.type === 'POOL' && (
                            <Layers x={-8} y={-8} width={16} height={16} className="cc-svg-node__icon" aria-hidden="true" />
                          )}
                          {node.type === 'CASE' && (
                            <FileCheck2 x={-8} y={-8} width={16} height={16} className="cc-svg-node__icon" aria-hidden="true" />
                          )}
                          {node.type === 'SIGNATORY' && (
                            <ShieldCheck x={-8} y={-8} width={16} height={16} className="cc-svg-node__icon" aria-hidden="true" />
                          )}
                          {node.type === 'DISBURSEMENT' && (
                            <CheckCircle2 x={-8} y={-8} width={16} height={16} className="cc-svg-node__icon" aria-hidden="true" />
                          )}

                          {isFlagged && (
                            <g transform="translate(12, -14)">
                              <circle r="7" className="cc-svg-node__badge" />
                              <text x="0" y="3" textAnchor="middle" className="cc-svg-node__badge-text">
                                !
                              </text>
                            </g>
                          )}

                          <text x="0" y="33" textAnchor="middle" className="cc-svg-node__label">
                            {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                          </text>
                          <text x="0" y="47" textAnchor="middle" className="cc-svg-node__sub">
                            {node.sublabel.length > 24 ? `${node.sublabel.slice(0, 23)}…` : node.sublabel}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <figcaption className="cc-graph-legend">
                  <span><i className="cc-graph-dot is-inflow" /> Inflow lot</span>
                  <span><i className="cc-graph-dot is-pool" /> Pool / earmark</span>
                  <span><i className="cc-graph-dot is-case" /> Need case</span>
                  <span><i className="cc-graph-dot is-signatory" /> Signatory</span>
                  <span><i className="cc-graph-dot is-disbursement" /> Payout</span>
                  <span><i className="cc-graph-dot is-flagged" /> Flagged risk</span>
                </figcaption>
              </figure>
            )}
          </section>

          <aside className="cc-policy-card cc-graph-inspector" aria-label="Node audit inspector">
            {selectedNode ? (
              <>
                <header className="cc-graph-inspector__head">
                  <div>
                    <p className="cc-pharmacy-receipt__label">Node audit inspector</p>
                    <h2 className="cc-graph-inspector__title">{selectedNode.label}</h2>
                    <p className="cc-policy-card__sub">{selectedNode.sublabel}</p>
                  </div>
                  <button
                    type="button"
                    className="cc-icon-btn"
                    aria-label="Clear node selection"
                    onClick={() => setSelectedNodeId(null)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </header>

                {selectedNode.alertId && (
                  <div className="cc-notice cc-notice--danger" role="alert">
                    <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" />
                    <div>
                      <strong>Forensic alert (Rule {selectedNode.alertRule})</strong>
                      <p>{selectedNode.alertText}</p>
                      <Link to={alertsPath} className="cc-link">
                        Open alert triage
                      </Link>
                    </div>
                  </div>
                )}

                <div className="cc-pharmacy-dialog__meta">
                  <span>Node flow volume</span>
                  <Money
                    amountMinor={selectedNode.amountMinor}
                    currency={selectedNode.currency}
                    className="cc-bank-amount"
                  />
                </div>

                {selectedNode.type === 'POOL' && selectedNode.remainingMinor !== undefined && (
                  <div className="cc-pharmacy-dialog__meta">
                    <span>Unallocated balance</span>
                    <Money
                      amountMinor={selectedNode.remainingMinor}
                      currency={selectedNode.currency}
                      className="cc-bank-amount"
                    />
                  </div>
                )}

                <dl className="cc-graph-dl">
                  <div>
                    <dt>Stage</dt>
                    <dd>{STAGE_LABELS[selectedNode.type]}</dd>
                  </div>

                  {selectedNode.channel && (
                    <div>
                      <dt>Rail channel</dt>
                      <dd>{selectedNode.channel}</dd>
                    </div>
                  )}

                  {selectedNode.metadata?.needCategory && (
                    <div>
                      <dt>Need category</dt>
                      <dd>{selectedNode.metadata.needCategory}</dd>
                    </div>
                  )}

                  {selectedNode.metadata?.state && (
                    <div>
                      <dt>Case state</dt>
                      <dd>{selectedNode.metadata.state}</dd>
                    </div>
                  )}

                  {selectedNode.metadata?.earmark && (
                    <div>
                      <dt>Earmark</dt>
                      <dd>{selectedNode.metadata.earmark}</dd>
                    </div>
                  )}

                  {selectedNode.metadata?.signerAddress && (
                    <div className="is-stack">
                      <dt>Signatory address</dt>
                      <dd className="cc-graph-code">{selectedNode.metadata.signerAddress}</dd>
                    </div>
                  )}

                  {selectedNode.metadata?.justification && (
                    <div className="is-stack">
                      <dt>Case justification</dt>
                      <dd>{selectedNode.metadata.justification}</dd>
                    </div>
                  )}

                  {selectedNode.metadata?.studentIdentifierHash && (
                    <div className="is-stack">
                      <dt>Student identity hash</dt>
                      <dd className="cc-graph-code">{selectedNode.metadata.studentIdentifierHash}</dd>
                    </div>
                  )}

                  {selectedNode.metadata?.donorRef && (
                    <div className="is-stack">
                      <dt>Donor reference HMAC</dt>
                      <dd className="cc-graph-code">{selectedNode.metadata.donorRef}</dd>
                    </div>
                  )}

                  {selectedNode.metadata?.evidenceCid && (
                    <div className="is-stack">
                      <dt>IPFS proof CID</dt>
                      <dd>
                        <a
                          href={`https://ipfs.io/ipfs/${selectedNode.metadata.evidenceCid}`}
                          target="_blank"
                          rel="noreferrer"
                          className="cc-link cc-graph-ipfs"
                        >
                          <span>{selectedNode.metadata.evidenceCid}</span>
                          <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      </dd>
                    </div>
                  )}

                  {selectedNode.txHash && (
                    <div className="is-stack">
                      <dt>Anchor / ledger hash</dt>
                      <dd className="cc-graph-code">{selectedNode.txHash}</dd>
                    </div>
                  )}
                </dl>

                <div className="cc-graph-inspector__footer">
                  {selectedNode.type === 'INFLOW' && (
                    <Link
                      to={`/trace?receipt=${encodeURIComponent(selectedNode.label)}`}
                      className="cc-btn cc-btn--primary cc-btn--sm cc-btn--block"
                    >
                      <Search size={14} aria-hidden="true" />
                      <span>Trace receipt on public ledger</span>
                    </Link>
                  )}

                  {selectedNode.type === 'CASE' && (
                    <Link to={casesPath} className="cc-btn cc-btn--primary cc-btn--sm cc-btn--block">
                      <FileCheck2 size={14} aria-hidden="true" />
                      <span>Inspect in cases queue</span>
                    </Link>
                  )}

                  {selectedNode.type === 'SIGNATORY' && (
                    <Link to={signingPath} className="cc-btn cc-btn--secondary cc-btn--sm cc-btn--block">
                      <ShieldCheck size={14} aria-hidden="true" />
                      <span>View 2-of-3 release queue</span>
                    </Link>
                  )}

                  {selectedNode.type === 'DISBURSEMENT' && (
                    <Link
                      to={disbursementsPath}
                      className="cc-btn cc-btn--secondary cc-btn--sm cc-btn--block"
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      <span>View disbursement logs</span>
                    </Link>
                  )}
                </div>
              </>
            ) : (
              <div className="cc-cases-empty">
                <span className="cc-empty__icon" aria-hidden="true">
                  <Network size={22} strokeWidth={1.6} />
                </span>
                <h3>No node selected</h3>
                <p>
                  Select any node from the live graph or table once transactions exist to inspect cryptographic proofs and allocations.
                </p>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
