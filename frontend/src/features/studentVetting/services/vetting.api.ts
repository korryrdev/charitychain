import { httpClient } from '../../../services/httpClient';

export const studentRecordsApi = Object.freeze({
  mine: () => httpClient.get('/university-records/me')
});

export const vettingApi = Object.freeze({
  policy: () => httpClient.get('/vetting/policy'),
  run: (runId: string) => httpClient.get(`/vetting/runs/${runId}`),
  checklist: (applicationId: string) => httpClient.get(`/vetting/applications/${applicationId}/checklist`),
  quorum: (applicationId: string) => httpClient.get(`/approvals/applications/${applicationId}/quorum`)
});
