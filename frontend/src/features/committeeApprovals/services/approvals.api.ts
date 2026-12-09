import { httpClient } from '../../../services/httpClient';
import { mapResponseError } from '../../../services/errorMapper';
import { createRequestId } from '../../../services/requestId';

export type CommitteeReportType = 'activity' | 'decisions' | 'commitments' | 'members';
export type CommitteeReportFormat = 'pdf' | 'csv';
export type CommitteeReportCategory = 'ALL' | 'CASH' | 'GOODS';

const defaultApiBaseUrl: string = import.meta.env?.VITE_API_BASE_URL ?? '/api/v1';

function extractFilename(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return match?.[1] ?? fallback;
}

const qs = (input: Record<string, unknown> = {}): string => {
  const entries = Object.entries(input)
    .filter(([, entry]) => entry !== undefined && entry !== null && entry !== '')
    .map(([key, entry]): [string, string] => [key, String(entry)]);
  const value = new URLSearchParams(entries).toString();
  return value ? `?${value}` : '';
};

export const approvalsApi = Object.freeze({
  queue: (filters: Record<string, unknown> = {}) => httpClient.get(`/applications/review${qs(filters)}`),
  application: (id: string) => httpClient.get(`/applications/${id}`),
  transition: (id: string, payload: { status: string; reason: string; version: number }) =>
    httpClient.post(`/applications/${id}/status`, payload),
  eligibilityChecklist: (id: string) => httpClient.get(`/vetting/applications/${id}/checklist`),
  studentEvidence: (id: string) => httpClient.get(`/vetting/applications/${id}/student-evidence`),
  saveEligibilityChecklist: (
    id: string,
    payload: { checks: Array<{ criterionId: string; checked: boolean; notes?: string | null }> }
  ) => httpClient.request(`/vetting/applications/${id}/checklist`, { method: 'PUT', body: payload }),
  runVetting: (id: string) => httpClient.post(`/vetting/applications/${id}`),
  rounds: (id: string) => httpClient.get(`/approvals/applications/${id}/rounds`),
  quorum: (id: string) => httpClient.get(`/approvals/applications/${id}/quorum`),
  vote: (
    id: string,
    payload: {
      decision: 'APPROVE' | 'DECLINE';
      rationale: string;
      criteriaChecks?: Array<{ criterionId: string; checked: boolean; notes?: string | null }>;
    }
  ) => httpClient.post(`/approvals/applications/${id}/vote`, payload),
  open: (id: string, payload: Record<string, unknown>) => httpClient.post(`/approvals/applications/${id}/rounds`, payload),
  round: (id: string) => httpClient.get(`/approvals/rounds/${id}`),
  decide: (id: string, payload: Record<string, unknown>) => httpClient.post(`/approvals/rounds/${id}/decisions`, payload),
  conflicts: (id: string) => httpClient.get(`/committee/applications/${id}/conflicts`),
  declareConflict: (id: string, payload: Record<string, unknown>) =>
    httpClient.post(`/committee/applications/${id}/conflicts`, payload),
  members: () => httpClient.get('/committee/members'),
  me: () => httpClient.get('/committee/me'),
  claimSeat: () => httpClient.post('/committee/me/seat'),
  reportsSummary: (category: CommitteeReportCategory = 'ALL') =>
    httpClient.get(`/committee/reports/summary${qs({ category })}`),
  async downloadReport(
    reportType: CommitteeReportType,
    format: CommitteeReportFormat,
    category: CommitteeReportCategory = 'ALL'
  ): Promise<string> {
    const query = qs({ format, category });
    const response = await fetch(
      `${defaultApiBaseUrl}/committee/reports/${encodeURIComponent(reportType)}${query}`,
      {
        method: 'GET',
        credentials: 'include',
        headers: {
          accept: format === 'pdf' ? 'application/pdf' : 'text/csv',
          'x-request-id': createRequestId(),
        },
      }
    );
    if (!response.ok) throw await mapResponseError(response);
    const blob = await response.blob();
    const fallback = `charitychain-committee-${reportType}.${format}`;
    const filename = extractFilename(response.headers.get('content-disposition'), fallback);
    if (
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function' &&
      typeof document !== 'undefined'
    ) {
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }
    return filename;
  },
});
