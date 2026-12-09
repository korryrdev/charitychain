import { Fragment, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, Search } from 'lucide-react';

export interface PublicDonationRecord {
  reference: string;
  donorDisplay: string;
  displayMode: 'ANONYMOUS' | 'ALIAS' | 'REAL_NAME' | string;
  tier?: string | null;
  category: string;
  channel: string;
  amount?: number | null;
  currency?: string;
  summary: string;
  status: string;
  donatedAt?: string | null;
}

interface DonorDonationGroup {
  key: string;
  donorDisplay: string;
  displayMode: string;
  tier?: string | null;
  entries: PublicDonationRecord[];
  latestDate?: string | null;
}

type ModeFilter = 'ALL' | 'ANONYMOUS' | 'ALIAS' | 'REAL_NAME';

const MODE_LABELS: Record<string, string> = {
  ANONYMOUS: 'Anonymous',
  ALIAS: 'Alias',
  REAL_NAME: 'Named',
};

const formatChannel = (channel: string) => {
  const upper = channel.toUpperCase();
  if (upper === 'MPESA_STK') return 'M-Pesa STK';
  if (upper === 'MPESA_PAYBILL') return 'M-Pesa Paybill';
  if (upper === 'PHYSICAL_DESK') return 'Physical Desk';
  return channel.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
};

const formatDate = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-KE', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';

function summarizeGroupContribution(entries: PublicDonationRecord[]): string {
  let totalMoney = 0;
  let goodsCount = 0;
  let currency = 'KES';

  for (const entry of entries) {
    if (entry.currency) currency = entry.currency;
    if (entry.category === 'MONEY' && entry.amount) {
      totalMoney += Number(entry.amount);
    } else if (entry.category === 'GOODS') {
      goodsCount += 1;
    } else {
      if (entry.amount) totalMoney += Number(entry.amount);
      goodsCount += 1;
    }
  }

  const parts: string[] = [];
  if (totalMoney > 0) parts.push(`${currency} ${totalMoney.toLocaleString('en-KE')}`);
  if (goodsCount > 0) parts.push(`${goodsCount} goods ${goodsCount === 1 ? 'donation' : 'donations'}`);
  return parts.length ? parts.join(' + ') : `${entries.length} contributions`;
}

function summarizeGroupChannel(entries: PublicDonationRecord[]): string {
  const unique = [...new Set(entries.map((e) => formatChannel(e.channel)))];
  return unique.length === 1 ? unique[0] : `${unique.length} channels`;
}

function summarizeGroupStatus(entries: PublicDonationRecord[]): string {
  const unique = [...new Set(entries.map((e) => e.status.replaceAll('_', ' ')))];
  return unique.length === 1 ? unique[0] : `${entries.length} confirmed`;
}

export function PublicDonationsLedger({ donations }: { donations: PublicDonationRecord[] }) {
  const [modeFilter, setModeFilter] = useState<ModeFilter>('ALL');
  const [search, setSearch] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const counts = useMemo(() => {
    let anonymous = 0;
    let alias = 0;
    let realName = 0;
    for (const item of donations) {
      if (item.displayMode === 'REAL_NAME') realName += 1;
      else if (item.displayMode === 'ALIAS') alias += 1;
      else anonymous += 1;
    }
    return { all: donations.length, anonymous, alias, realName };
  }, [donations]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return donations.filter((item) => {
      if (modeFilter !== 'ALL' && item.displayMode !== modeFilter) return false;
      if (!query) return true;
      return `${item.donorDisplay} ${item.reference} ${item.summary} ${item.category} ${item.channel} ${formatChannel(item.channel)} ${item.displayMode}`
        .toLowerCase()
        .includes(query);
    });
  }, [donations, modeFilter, search]);

  const groups = useMemo<DonorDonationGroup[]>(() => {
    const map = new Map<string, DonorDonationGroup>();
    for (const item of filtered) {
      const isAnon = item.displayMode === 'ANONYMOUS';
      const key = isAnon
        ? 'ANONYMOUS::ALL'
        : `${item.displayMode}::${item.donorDisplay.trim().toLowerCase()}`;
      const existing = map.get(key);
      if (existing) {
        existing.entries.push(item);
        if (!existing.tier && item.tier) existing.tier = item.tier;
        const curTs = existing.latestDate ? new Date(existing.latestDate).getTime() : 0;
        const itemTs = item.donatedAt ? new Date(item.donatedAt).getTime() : 0;
        if (itemTs > curTs) existing.latestDate = item.donatedAt;
      } else {
        map.set(key, {
          key,
          donorDisplay: isAnon ? 'Anonymous donor' : item.donorDisplay,
          displayMode: item.displayMode,
          tier: item.tier,
          entries: [item],
          latestDate: item.donatedAt,
        });
      }
    }
    return Array.from(map.values()).map((group) => ({
      ...group,
      donorDisplay:
        group.displayMode === 'ANONYMOUS' && group.entries.length > 1
          ? 'Anonymous donations'
          : group.donorDisplay,
    }));
  }, [filtered]);

  const toggleGroup = (key: string) => {
    setExpandedKeys((current) => ({ ...current, [key]: !current[key] }));
  };

  return (
    <section className="public-donations-card" aria-labelledby="public-donations-title">
      <div className="public-donations-card__head">
        <div>
          <h2 id="public-donations-title">Confirmed public donations</h2>
          <p className="public-donations-card__sub">
            Verified monetary and goods contributions displayed strictly under each donor&rsquo;s
            chosen dashboard privacy preference (Anonymous, Alias, or Real Name). Donors with
            multiple contributions are grouped into an expandable row.
          </p>
        </div>
        <div className="public-donations-pills" role="group" aria-label="Filter by privacy mode">
          {(
            [
              { id: 'ALL', label: `All (${counts.all})` },
              { id: 'ANONYMOUS', label: `Anonymous (${counts.anonymous})` },
              { id: 'ALIAS', label: `Alias (${counts.alias})` },
              { id: 'REAL_NAME', label: `Named (${counts.realName})` },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              className={`public-donations-pill${modeFilter === option.id ? ' is-active' : ''}`}
              aria-pressed={modeFilter === option.id}
              onClick={() => setModeFilter(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="public-donations-search">
        <Search size={15} aria-hidden="true" />
        <label htmlFor="public-donations-search-input" className="cc-sr-only">
          Search donations by donor, reference, or item
        </label>
        <input
          id="public-donations-search-input"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by donor alias, reference, item, or channel…"
        />
      </div>

      {groups.length === 0 ? (
        <div className="public-donations-empty">
          <Lock size={20} strokeWidth={1.6} aria-hidden="true" />
          <p>
            {donations.length === 0
              ? 'No confirmed public donations are recorded yet.'
              : 'No donations match your current search or privacy filter.'}
          </p>
        </div>
      ) : (
        <div className="public-donations-table-wrap" tabIndex={0} role="region" aria-labelledby="public-donations-title">
          <table className="public-donations-table">
            <thead>
              <tr>
                <th scope="col">Donor</th>
                <th scope="col">Privacy mode</th>
                <th scope="col">Reference</th>
                <th scope="col">Contribution</th>
                <th scope="col">Channel</th>
                <th scope="col">Status</th>
                <th scope="col">Date</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => {
                const isGrouped = group.entries.length > 1;
                const isExpanded = Boolean(expandedKeys[group.key]);

                if (!isGrouped) {
                  const item = group.entries[0];
                  return (
                    <tr key={item.reference}>
                      <th scope="row">
                        <span className="public-donations-donor-cell">
                          <span>{item.donorDisplay}</span>
                          {item.tier && item.tier !== 'UNRANKED' && (
                            <span className="public-donations-tier">{item.tier}</span>
                          )}
                        </span>
                      </th>
                      <td>
                        <span className={`public-donations-badge public-donations-badge--${item.displayMode.toLowerCase()}`}>
                          {MODE_LABELS[item.displayMode] ?? item.displayMode}
                        </span>
                      </td>
                      <td className="public-donations-mono">{item.reference}</td>
                      <td>{item.summary}</td>
                      <td>{formatChannel(item.channel)}</td>
                      <td>{item.status.replaceAll('_', ' ')}</td>
                      <td>{formatDate(item.donatedAt)}</td>
                    </tr>
                  );
                }

                return (
                  <Fragment key={group.key}>
                    <tr className={`public-donations-group-row${isExpanded ? ' is-expanded' : ''}`}>
                      <th scope="row">
                        <button
                          type="button"
                          className="public-donations-group-toggle"
                          aria-expanded={isExpanded}
                          onClick={() => toggleGroup(group.key)}
                        >
                          {isExpanded ? (
                            <ChevronDown size={16} aria-hidden="true" />
                          ) : (
                            <ChevronRight size={16} aria-hidden="true" />
                          )}
                          <span className="public-donations-donor-cell">
                            <span>{group.donorDisplay}</span>
                            {group.tier && group.tier !== 'UNRANKED' && (
                              <span className="public-donations-tier">{group.tier}</span>
                            )}
                          </span>
                        </button>
                      </th>
                      <td>
                        <span className={`public-donations-badge public-donations-badge--${group.displayMode.toLowerCase()}`}>
                          {MODE_LABELS[group.displayMode] ?? group.displayMode}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="public-donations-count-pill"
                          aria-expanded={isExpanded}
                          onClick={() => toggleGroup(group.key)}
                        >
                          {isExpanded
                            ? `Hide ${group.entries.length} donations`
                            : `${group.entries.length} donations`}
                        </button>
                      </td>
                      <td>
                        <strong>{summarizeGroupContribution(group.entries)}</strong>
                      </td>
                      <td>{summarizeGroupChannel(group.entries)}</td>
                      <td>{summarizeGroupStatus(group.entries)}</td>
                      <td>{formatDate(group.latestDate)}</td>
                    </tr>
                    {isExpanded &&
                      group.entries.map((entry) => (
                        <tr key={entry.reference} className="public-donations-child-row">
                          <td className="public-donations-child-indent">
                            <span className="public-donations-child-branch" aria-hidden="true">↳</span>
                            <span>{entry.category === 'MONEY' ? 'Money donation' : 'Physical goods'}</span>
                          </td>
                          <td>
                            <span className="public-donations-child-muted">—</span>
                          </td>
                          <td className="public-donations-mono">{entry.reference}</td>
                          <td>{entry.summary}</td>
                          <td>{formatChannel(entry.channel)}</td>
                          <td>{entry.status.replaceAll('_', ' ')}</td>
                          <td>{formatDate(entry.donatedAt)}</td>
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
