import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  IdCard,
  Inbox,
  RefreshCw,
  Scale,
  X,
} from 'lucide-react';
import { AppealForm, type AppealFormValues } from '../../features/complaints/components/AppealForm';
import { complaintsApi } from '../../features/complaints/services/complaints.api';
import { applicationsApi } from '../../features/assistanceApplications/services/applications.api';
import { getErrorMessage } from '../../services/errorMapper';

interface AppealApplicationSummary {
  id: string;
  reference: string;
  type: string;
  [key: string]: any;
}

interface AppealRecord {
  id: string;
  applicationId?: string | null;
  category: string;
  message: string;
  status: string;
  createdAt?: string;
}

const CATEGORY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  VETTING_DECISION: 'Vetting decision',
  UNIVERSITY_RECORD: 'University record discrepancy',
  APPLICATION_STATUS: 'Application status',
  GOODS_COLLECTION: 'Goods collection',
  OTHER: 'Other',
});

function statusTone(status: string): string {
  const upper = status.toUpperCase();
  if (upper === 'RESOLVED' || upper === 'APPROVED') return 'success';
  if (upper === 'DISMISSED' || upper === 'REJECTED') return 'danger';
  return 'warning';
}

export function StudentAppealsPage() {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const appealsQuery = useQuery<{ items?: AppealRecord[] }>({
    queryKey: ['student-appeals'],
    queryFn: async () => (await complaintsApi.myAppeals()) as { items?: AppealRecord[] },
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

  const applicationsQuery = useQuery<{ items?: AppealApplicationSummary[] }>({
    queryKey: ['student-appeals-applications'],
    queryFn: async () =>
      (await applicationsApi.mine({ pageSize: 50 })) as { items?: AppealApplicationSummary[] },
    refetchOnWindowFocus: true,
  });

  const createMutation = useMutation({
    mutationFn: async (payload: AppealFormValues) =>
      (await complaintsApi.createAppeal(payload)) as { appeal: AppealRecord },
    onSuccess: async () => {
      setSubmitError(null);
      setNotice('Review request logged. An administrator or vetting officer will inspect it.');
      await queryClient.invalidateQueries({ queryKey: ['student-appeals'] });
    },
    onError: (cause: unknown) => {
      setNotice(null);
      setSubmitError(getErrorMessage(cause, 'Unable to submit review request.'));
    },
  });

  const appeals = useMemo(() => appealsQuery.data?.items ?? [], [appealsQuery.data]);
  const applications = useMemo(
    () => applicationsQuery.data?.items ?? [],
    [applicationsQuery.data]
  );

  const applicationLookup = useMemo(() => {
    const map = new Map<string, AppealApplicationSummary>();
    for (const app of applications) map.set(app.id, app);
    return map;
  }, [applications]);

  const refreshAll = () => {
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['student-appeals'] }),
      queryClient.invalidateQueries({ queryKey: ['student-appeals-applications'] }),
    ]);
  };

  const loadError = appealsQuery.isError
    ? getErrorMessage(appealsQuery.error, 'Unable to load appeals.')
    : null;
  const activeError = submitError || loadError;

  return (
    <section
      aria-labelledby="student-appeals-heading"
      className="portal-page student-page student-workspace appeals-page"
    >
      <header className="cc-access-header cc-appeals-header">
        <div className="cc-appeals-header__intro">
          <p className="section-kicker">Review and correction</p>
          <h1 id="student-appeals-heading">Report a discrepancy or request a review.</h1>
          <p className="cc-student-lead">
            Appeals do not overwrite your university record or alter a committee decision. They log a traceable review request while the original institutional evidence remains intact.
          </p>
        </div>

        <div className="cc-student-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            disabled={appealsQuery.isFetching || applicationsQuery.isFetching}
            onClick={refreshAll}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{appealsQuery.isFetching ? 'Syncing…' : 'Refresh'}</span>
          </button>
          <Link to="/student/record" className="cc-btn cc-btn--secondary cc-btn--sm">
            <IdCard size={15} strokeWidth={2} aria-hidden="true" />
            <span>University record</span>
          </Link>
          <Link to="/student/applications" className="cc-btn cc-btn--secondary cc-btn--sm">
            <FileText size={15} strokeWidth={2} aria-hidden="true" />
            <span>Applications</span>
          </Link>
        </div>
      </header>

      {(notice || activeError) && (
        <div
          role={activeError ? 'alert' : 'status'}
          className={`cc-notice ${activeError ? 'cc-notice--danger' : 'cc-notice--success'} cc-student-alert`}
        >
          {activeError ? (
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          )}
          <div className="cc-student-alert__body">
            <p>{activeError ?? notice}</p>
          </div>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss notice"
            onClick={() => {
              setNotice(null);
              setSubmitError(null);
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="cc-appeals-grid">
        <section className="cc-policy-card cc-appeals-form-card" aria-labelledby="new-appeal-heading">
          <div className="cc-policy-card__head">
            <div>
              <h2 id="new-appeal-heading">New review request</h2>
              <p className="cc-policy-card__sub">
                Select what needs checking and explain the discrepancy clearly. Submitted entries save directly to the audit queue.
              </p>
            </div>
            <span className="cc-inv-card__icon" aria-hidden="true">
              <Scale size={18} strokeWidth={1.9} />
            </span>
          </div>

          <AppealForm
            applications={applications}
            onSubmit={async (payload) => {
              await createMutation.mutateAsync(payload);
            }}
            pending={createMutation.isPending}
          />
        </section>

        <section className="cc-policy-card cc-appeals-list-card" aria-labelledby="submitted-appeals-heading">
          <div className="cc-policy-card__head">
            <div>
              <h2 id="submitted-appeals-heading">Your submitted requests</h2>
              <p className="cc-policy-card__sub">
                Live status updates sync automatically from the review queue.
              </p>
            </div>
            <span className="cc-muted-count">
              {appeals.length} {appeals.length === 1 ? 'request' : 'requests'}
            </span>
          </div>

          {appealsQuery.isLoading ? (
            <p className="cc-registry-muted" role="status">
              Loading your submitted requests…
            </p>
          ) : appeals.length ? (
            <div className="cc-appeal-cards">
              {appeals.map((appeal) => {
                const linkedApp = appeal.applicationId
                  ? applicationLookup.get(appeal.applicationId)
                  : null;
                return (
                  <article key={appeal.id} className="cc-appeal-card">
                    <div className="cc-appeal-card__top">
                      <strong>
                        {CATEGORY_LABELS[appeal.category] ?? appeal.category.replaceAll('_', ' ')}
                      </strong>
                      <span className={`cc-student-status cc-student-status--${statusTone(appeal.status)}`}>
                        {appeal.status.replaceAll('_', ' ')}
                      </span>
                    </div>
                    <p className="cc-appeal-card__message">{appeal.message}</p>
                    <div className="cc-appeal-card__meta">
                      {linkedApp && <span>Application: {linkedApp.reference}</span>}
                      {appeal.createdAt && (
                        <span>
                          Submitted {new Date(appeal.createdAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="cc-empty">
              <span className="cc-empty__icon" aria-hidden="true">
                <Inbox size={24} strokeWidth={1.6} />
              </span>
              <p className="cc-empty__title">No review requests submitted</p>
              <p className="cc-empty__hint">
                When you report a record discrepancy or appeal a vetting decision, it appears here with live review status.
              </p>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
