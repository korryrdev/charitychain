import { Link, useParams } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { SearchInput } from '../../components/forms/SearchInput';
import { applicationsApi } from '../../features/assistanceApplications/services/applications.api';
import {
  formatApplicationRequest,
  formatSupportType,
} from '../../features/assistanceApplications/utils/formatRequestedGoods';
import { useDebounce } from '../../hooks/useDebounce';
import { getErrorMessage } from '../../services/errorMapper';

const date = (value: string | null | undefined): string =>
  value
    ? new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value)
      )
    : '—';

function Timeline({ application }: { application: Record<string, any> }) {
  return (
    <ol className="application-timeline">
      {(application.history as Array<Record<string, any>>).map((entry, index) => (
        <li key={`${entry.version}-${entry.createdAt}`}>
          <span>{index + 1}</span>
          <div>
            <strong>{entry.toStatus.replaceAll('_', ' ')}</strong>
            <p>{entry.reason.replaceAll('_', ' ')}</p>
            <small>{date(entry.createdAt)}</small>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ApplicationTimelinePage() {
  const { applicationId } = useParams();
  const [application, setApplication] = useState<Record<string, any> | null>(null);
  const [items, setItems] = useState<Array<Record<string, any>>>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const debouncedQuery = useDebounce(query, 150).trim().toLowerCase();

  useEffect(() => {
    const request = applicationId
      ? applicationsApi.get(applicationId).then(({ application: value }) => setApplication(value))
      : applicationsApi.mine({ pageSize: 50 }).then(({ items: value }) => setItems(value ?? []));
    request.catch((cause: unknown) =>
      setError(getErrorMessage(cause, 'Unable to load applications.'))
    );
  }, [applicationId]);

  const filteredItems = useMemo(
    () =>
      items.filter((item) => {
        if (!debouncedQuery) return true;
        return `${item.reference ?? ''} ${item.type ?? ''} ${formatSupportType(item.type)} ${item.status ?? ''} ${formatApplicationRequest(item)}`
          .toLowerCase()
          .includes(debouncedQuery);
      }),
    [items, debouncedQuery]
  );

  if (error) return <main className="portal-page"><p className="form-error" role="alert">{error}</p></main>;
  if (!applicationId) {
    return (
      <main className="portal-page">
        <p className="section-kicker">My assistance requests</p>
        <h1>Application timeline</h1>
        <SearchInput
          id="student-applications-search"
          label="Search applications"
          value={query}
          onChange={setQuery}
          placeholder="Search by reference, type, or status…"
        />
        {filteredItems.length ? (
          <div className="student-application-list">
            {filteredItems.map((item) => (
              <Link key={item.id} to={`/student/applications/${item.id}`}>
                <span>{item.reference}</span>
                <strong>{formatSupportType(item.type)} · {formatApplicationRequest(item)}</strong>
                <small>{item.status.replaceAll('_', ' ')}</small>
              </Link>
            ))}
          </div>
        ) : (
          <p className="muted">
            {items.length ? 'No applications match your search.' : 'No assistance requests are available.'}
          </p>
        )}
      </main>
    );
  }
  if (!application) return <main className="portal-page"><p className="loading-state">Loading application…</p></main>;
  return <main className="portal-page application-timeline-page"><p className="section-kicker">{application.reference}</p><h1>{formatSupportType(application.type, 'title')}</h1><section className="application-summary"><div><span>{application.type === 'GOODS' ? 'Requested physical goods' : 'Requested'}</span><strong>{formatApplicationRequest(application)}</strong></div><div><span>Current status</span><strong>{application.status.replaceAll('_', ' ')}</strong></div><div><span>Semester</span><strong>{application.semester.name}</strong></div></section><p className="application-reason">{application.reason}</p><Timeline application={application} /><div className="application-timeline-page__actions"><Link className="primary-button" to={`/student/applications/${application.id}/vetting`}>View committee assessment</Link>{['DRAFT', 'SUBMITTED'].includes(application.status) && <button className="secondary-button" type="button" onClick={async () => { await applicationsApi.cancel(application.id); window.location.reload(); }}>Cancel request</button>}</div></main>;
}
