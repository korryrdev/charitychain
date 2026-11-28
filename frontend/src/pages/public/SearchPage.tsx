import { useMemo, useSyncExternalStore } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CircleHelp,
  Compass,
  HandHeart,
  Layers,
  Receipt,
  Scale,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { SearchEmpty } from '../../components/feedback/SearchEmpty';
import { SearchInput } from '../../components/forms/SearchInput';
import { Highlight } from '../../components/ui/Highlight';
import { FAQ_ITEMS, searchEverything } from '../../features/help/helpData';
import { useDebounce } from '../../hooks/useDebounce';
import { authStore } from '../../store/auth.store';

type SearchScope = 'all' | 'pages' | 'faqs' | 'guides' | 'troubleshooting';

const SCOPE_META: { id: SearchScope; label: string; icon: LucideIcon }[] = [
  { id: 'all', label: 'All results', icon: Layers },
  { id: 'pages', label: 'Destinations & tools', icon: Compass },
  { id: 'faqs', label: 'Questions (FAQ)', icon: CircleHelp },
  { id: 'guides', label: 'Role guides', icon: BookOpen },
  { id: 'troubleshooting', label: 'Troubleshooting', icon: TriangleAlert },
];

const QUICK_EXAMPLES = ['student email', 'tracking', '2-of-3 approval', 'goods limits', 'blockchain proof'];

const FEATURED_PATHWAYS = [
  {
    to: '/track',
    title: 'Track a donation privately',
    description: 'Check gift status using your Tracking ID (MAL-…) and private verification secret.',
    icon: Receipt,
  },
  {
    to: '/trace',
    title: 'Trace receipt flow & audit proof',
    description: 'Inspect how confirmed funds moved and verify ledger anchors with an MLK receipt code.',
    icon: ShieldCheck,
  },
  {
    to: '/transparency',
    title: 'Public transparency ledger',
    description: 'Review confirmed inflows, central pool balance, disbursements, and goods releases.',
    icon: Scale,
  },
  {
    to: '/donor/donate',
    title: 'Give monetary or goods support',
    description: 'Contribute via M-Pesa, Paybill, bank channels, or declare physical items.',
    icon: HandHeart,
  },
];

function isValidScope(value: string | null): value is SearchScope {
  return value === 'all' || value === 'pages' || value === 'faqs' || value === 'guides' || value === 'troubleshooting';
}

export function SearchPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { session } = useSyncExternalStore(authStore.subscribe, authStore.get);

  const query = searchParams.get('q') ?? '';
  const rawScope = searchParams.get('type');
  const scope: SearchScope = isValidScope(rawScope) ? rawScope : 'all';

  const normalizedQuery = useDebounce(query, 120).trim();

  const updateParams = (updates: { q?: string; type?: SearchScope }) => {
    const next = new URLSearchParams(searchParams);
    if (updates.q !== undefined) {
      if (updates.q) next.set('q', updates.q);
      else next.delete('q');
    }
    if (updates.type !== undefined) {
      if (updates.type !== 'all') next.set('type', updates.type);
      else next.delete('type');
    }
    setSearchParams(next, { replace: true });
  };

  const results = useMemo(
    () => searchEverything(normalizedQuery, session, { currentPath: '/search', limit: 24 }),
    [normalizedQuery, session]
  );

  const counts: Record<SearchScope, number> = {
    all:
      (results.trackingMatch ? 1 : 0) +
      results.pages.length +
      results.faqs.length +
      results.guides.length +
      results.troubleshooting.length,
    pages: (results.trackingMatch ? 1 : 0) + results.pages.length,
    faqs: results.faqs.length,
    guides: results.guides.length,
    troubleshooting: results.troubleshooting.length,
  };

  const showPages = (scope === 'all' || scope === 'pages') && results.pages.length > 0;
  const showFaqs = (scope === 'all' || scope === 'faqs') && results.faqs.length > 0;
  const showGuides = (scope === 'all' || scope === 'guides') && results.guides.length > 0;
  const showIssues = (scope === 'all' || scope === 'troubleshooting') && results.troubleshooting.length > 0;
  const visibleCount = counts[scope];

  return (
    <div className="cc-page">
      <section className="cc-hero">
        <div className="cc-container">
          <p className="cc-eyebrow">Search CharityChain</p>
          <h1 className="cc-hero__title">Find destinations, answers, or receipt records.</h1>
          <p className="cc-hero__lead">
            Look up a Tracking ID, jump directly to a public ledger or portal workflow, or read plain-language answers on giving and eligibility.
          </p>
          <SearchInput
            id="site-search-input"
            label="Search CharityChain"
            size="lg"
            value={query}
            onChange={(value) => updateParams({ q: value })}
            placeholder="Try “student email”, “2-of-3 approval”, or MAL-…"
          />
          <div className="cc-search-suggestions" aria-label="Suggested searches">
            <span className="cc-search-suggestions__label">Popular:</span>
            {QUICK_EXAMPLES.map((term) => (
              <button
                key={term}
                type="button"
                className={`cc-chip${normalizedQuery.toLowerCase() === term ? ' is-active' : ''}`}
                onClick={() => updateParams({ q: term, type: 'all' })}
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="cc-container cc-page__body">
        {results.trackingMatch && (
          <section className="cc-search-receipt" aria-label="Matched receipt action">
            <div className="cc-search-receipt__icon" aria-hidden="true">
              <Receipt size={22} strokeWidth={1.8} />
            </div>
            <div className="cc-search-receipt__copy">
              <p className="cc-eyebrow">
                {results.receiptKind === 'trace' ? 'Ledger trace code detected' : 'Private tracking ID detected'}
              </p>
              <h2>
                Code <code>{results.trackingMatch}</code>
              </h2>
              <p>
                {results.receiptKind === 'trace'
                  ? 'Open this receipt in the public trace view to inspect fund allocations and on-chain verification.'
                  : 'Private donation lookup requires your verification secret alongside this Tracking ID so donor details stay protected.'}
              </p>
            </div>
            <button
              type="button"
              className="cc-btn cc-btn--primary"
              onClick={() =>
                results.receiptKind === 'trace'
                  ? navigate(`/trace/${encodeURIComponent(results.trackingMatch!)}`)
                  : navigate('/track', { state: { trackingId: results.trackingMatch } })
              }
            >
              <span>{results.receiptKind === 'trace' ? 'Open ledger trace' : 'Open private lookup'}</span>
              <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </section>
        )}

        {!normalizedQuery ? (
          <>
            <section aria-labelledby="search-pathways-heading">
              <div className="cc-section-head">
                <h2 id="search-pathways-heading" className="cc-section-title">
                  Where most visitors start
                </h2>
                <Link className="cc-textlink" to="/help">
                  All role guides <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
                </Link>
              </div>
              <div className="cc-search-pathways">
                {FEATURED_PATHWAYS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link key={item.to} to={item.to} className="cc-topic">
                      <span className="cc-topic__icon" aria-hidden="true">
                        <Icon size={21} strokeWidth={1.75} />
                      </span>
                      <span className="cc-topic__title">{item.title}</span>
                      <span className="cc-topic__text">{item.description}</span>
                    </Link>
                  );
                })}
              </div>
            </section>

            <section aria-labelledby="search-popular-faq">
              <div className="cc-section-head">
                <h2 id="search-popular-faq" className="cc-section-title">
                  Frequently asked questions
                </h2>
                <Link className="cc-textlink" to="/faq">
                  Browse all FAQs <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
                </Link>
              </div>
              <div className="cc-search-cards cc-search-cards--two">
                {FAQ_ITEMS.slice(0, 4).map((faq) => (
                  <article key={faq.id} className="cc-search-card">
                    <span className="cc-search-card__eyebrow">{faq.category}</span>
                    <h3 className="cc-search-card__title">{faq.question}</h3>
                    <p className="cc-search-card__body">{faq.answer}</p>
                    <Link className="cc-textlink" to={`/faq?q=${encodeURIComponent(faq.question)}`}>
                      Read in FAQ <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                    </Link>
                  </article>
                ))}
              </div>
            </section>
          </>
        ) : (
          <div className="cc-split">
            <aside className="cc-split__aside" aria-label="Filter search results by type">
              <div className="cc-categories" role="group" aria-label="Result categories">
                {SCOPE_META.map((item) => {
                  const Icon = item.icon;
                  const active = scope === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`cc-category${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => updateParams({ type: item.id })}
                    >
                      <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                      <span className="cc-category__label">{item.label}</span>
                      <span className="cc-count" aria-hidden="true">
                        {counts[item.id]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            <section className="cc-split__main" aria-label="Search results">
              <p className="cc-results-meta" role="status" aria-live="polite">
                {visibleCount} {visibleCount === 1 ? 'result' : 'results'} for “{normalizedQuery}”
              </p>

              {visibleCount === 0 && !results.trackingMatch ? (
                <SearchEmpty
                  title={`No results for “${normalizedQuery}”`}
                  onClear={() => updateParams({ q: '', type: 'all' })}
                  clearLabel={scope !== 'all' ? 'Reset filters' : 'Clear search'}
                  hint={
                    scope !== 'all'
                      ? 'Nothing matched under this category. Reset filters or try a broader term.'
                      : 'Try fewer keywords, or browse the FAQ and role guides directly.'
                  }
                />
              ) : (
                <div className="cc-search-results">
                  {showPages && (
                    <section className="cc-search-section" aria-labelledby="sr-pages">
                      <h2 id="sr-pages" className="cc-search-section__title">
                        Destinations & tools
                      </h2>
                      <div className="cc-search-cards">
                        {results.pages.map((page) => (
                          <Link key={page.to} to={page.to} className="cc-search-row-card">
                            <div className="cc-search-row-card__main">
                              <div className="cc-search-row-card__head">
                                <span className="cc-search-row-card__title">
                                  <Highlight text={page.label} query={normalizedQuery} />
                                </span>
                                {page.section && <span className="cc-search-row-card__section">{page.section}</span>}
                              </div>
                              <p className="cc-search-row-card__desc">
                                <Highlight text={page.description} query={normalizedQuery} />
                              </p>
                              <span className="cc-search-row-card__path">{page.to}</span>
                            </div>
                            <ArrowRight size={17} strokeWidth={1.8} className="cc-search-row-card__arrow" aria-hidden="true" />
                          </Link>
                        ))}
                      </div>
                    </section>
                  )}

                  {showFaqs && (
                    <section className="cc-search-section" aria-labelledby="sr-faqs">
                      <h2 id="sr-faqs" className="cc-search-section__title">
                        Answers from FAQ
                      </h2>
                      <div className="cc-search-cards">
                        {results.faqs.map((faq) => (
                          <article key={faq.id} className="cc-search-card">
                            <span className="cc-search-card__eyebrow">{faq.category}</span>
                            <h3 className="cc-search-card__title">
                              <Highlight text={faq.question} query={normalizedQuery} />
                            </h3>
                            <p className="cc-search-card__body">
                              <Highlight text={faq.answer} query={normalizedQuery} />
                            </p>
                            <Link className="cc-textlink" to={`/faq?q=${encodeURIComponent(faq.question)}`}>
                              Open in FAQ <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                            </Link>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}

                  {showGuides && (
                    <section className="cc-search-section" aria-labelledby="sr-guides">
                      <h2 id="sr-guides" className="cc-search-section__title">
                        Step-by-step role guides
                      </h2>
                      <div className="cc-search-cards">
                        {results.guides.map((guide) => (
                          <article key={guide.id} className="cc-search-card">
                            <span className="cc-search-card__eyebrow">{guide.roleLabel} guide</span>
                            <h3 className="cc-search-card__title">
                              <Highlight text={guide.title} query={normalizedQuery} />
                            </h3>
                            <p className="cc-search-card__body">
                              <Highlight text={guide.summary} query={normalizedQuery} />
                            </p>
                            <Link className="cc-textlink" to={`/help?role=${encodeURIComponent(guide.id)}`}>
                              View steps <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                            </Link>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}

                  {showIssues && (
                    <section className="cc-search-section" aria-labelledby="sr-issues">
                      <h2 id="sr-issues" className="cc-search-section__title">
                        Troubleshooting
                      </h2>
                      <div className="cc-search-cards">
                        {results.troubleshooting.map((issue) => (
                          <article key={issue.id} className="cc-search-card">
                            <span className="cc-search-card__eyebrow">Common fix</span>
                            <h3 className="cc-search-card__title">
                              <Highlight text={issue.title} query={normalizedQuery} />
                            </h3>
                            <p className="cc-search-card__body">
                              <Highlight text={issue.body} query={normalizedQuery} />
                            </p>
                            <Link className="cc-textlink" to={`/help?q=${encodeURIComponent(issue.title)}`}>
                              Open in Help center <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                            </Link>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
