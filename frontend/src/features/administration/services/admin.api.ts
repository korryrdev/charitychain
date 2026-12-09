import { httpClient } from '../../../services/httpClient';
import { mapResponseError } from '../../../services/errorMapper';
import { createRequestId } from '../../../services/requestId';

type JsonRecord = Record<string, unknown>;
export type AdminReportType = 'overview' | 'donations' | 'applications' | 'inventory';
export type AdminReportFormat = 'pdf' | 'csv';

const defaultApiBaseUrl: string = import.meta.env?.VITE_API_BASE_URL ?? '/api/v1';

function extractFilename(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return match?.[1] ?? fallback;
}

export const adminApi = Object.freeze({
  overview: () => httpClient.get('/administration/overview'),
  activityLedger: () => httpClient.get('/administration/activity'),
  async downloadReport(reportType: AdminReportType, format: AdminReportFormat): Promise<string> {
    const response = await fetch(
      `${defaultApiBaseUrl}/administration/reports/${encodeURIComponent(reportType)}?format=${encodeURIComponent(format)}`,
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
    const fallback = `charitychain-${reportType}-report.${format}`;
    const filename = extractFilename(response.headers.get('content-disposition'), fallback);
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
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
  users: () => httpClient.get('/users?pageSize=100'),
  roles: () => httpClient.get('/roles'),
  composeAndInvite: (payload: JsonRecord) => httpClient.post('/roles/compose-and-invite', payload),
  createStaff: (payload: JsonRecord) => httpClient.post('/users/staff', payload),
  setUserStatus: (id: string, payload: JsonRecord) => httpClient.request(`/users/${id}/status`, { method: 'PATCH', body: payload }),
  deleteUser: (id: string) => httpClient.request(`/users/${id}`, { method: 'DELETE' }),
  replaceUserPermissions: (id: string, permissions: string[]) =>
    httpClient.request(`/roles/users/${id}/permissions`, { method: 'PUT', body: { permissions } }),
  assignRole: (id: string, role: string) => httpClient.request(`/roles/users/${id}/${role}`, { method: 'PUT' }),
  removeRole: (id: string, role: string) => httpClient.request(`/roles/users/${id}/${role}`, { method: 'DELETE' }),
  health: () => httpClient.get('/health'),
  integrationsHealth: () => httpClient.get('/administration/integrations'),
  activeVettingPolicy: () => httpClient.get('/vetting/policy'),
  vettingPolicies: () => httpClient.get('/vetting/policies'),
  publishVettingPolicy: (payload: JsonRecord) => httpClient.post('/vetting/policy', payload),
  eligibilityCriteria: (activeOnly = false) =>
    httpClient.get(`/vetting/criteria${activeOnly ? '?activeOnly=true' : ''}`),
  createEligibilityCriterion: (payload: JsonRecord) => httpClient.post('/vetting/criteria', payload),
  updateEligibilityCriterion: (id: string, payload: JsonRecord) =>
    httpClient.request(`/vetting/criteria/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  deleteEligibilityCriterion: (id: string) =>
    httpClient.request(`/vetting/criteria/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  universityRecord: (studentId: string) =>
    httpClient.get(`/university-records/${encodeURIComponent(studentId)}`),
  updateUniversityInstitutionalRecord: (studentId: string, payload: JsonRecord) =>
    httpClient.request(`/university-records/${encodeURIComponent(studentId)}/institutional-record`, {
      method: 'PUT',
      body: payload,
    }),
  inventoryCategories: () => httpClient.get('/inventory/categories'),
  createInventoryCategory: (payload: JsonRecord) => httpClient.post('/inventory/categories', payload),
  updateInventoryCategory: (id: string, payload: JsonRecord) =>
    httpClient.request(`/inventory/categories/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  deleteInventoryCategory: (id: string) =>
    httpClient.request(`/inventory/categories/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  inventoryItems: () => httpClient.get('/inventory/items'),
  createInventoryItem: (payload: JsonRecord) => httpClient.post('/inventory/items', payload),
  updateInventoryItem: (id: string, payload: JsonRecord) =>
    httpClient.request(`/inventory/items/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  deleteInventoryItem: (id: string) =>
    httpClient.request(`/inventory/items/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  inventoryLocations: () => httpClient.get('/inventory/locations'),
  createInventoryLocation: (payload: JsonRecord) => httpClient.post('/inventory/locations', payload),
  auditLogs: (params?: {
    q?: string;
    action?: string;
    entityType?: string;
    page?: number;
    pageSize?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.q?.trim()) qs.set('q', params.q.trim());
    if (params?.action?.trim()) qs.set('action', params.action.trim());
    if (params?.entityType?.trim()) qs.set('entityType', params.entityType.trim());
    if (params?.page && params.page > 1) qs.set('page', String(params.page));
    qs.set('pageSize', String(params?.pageSize ?? 25));
    return httpClient.get(`/audit-logs?${qs.toString()}`);
  },
  exportAuditLogs: (params?: { q?: string; action?: string; entityType?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q?.trim()) qs.set('q', params.q.trim());
    if (params?.action?.trim()) qs.set('action', params.action.trim());
    if (params?.entityType?.trim()) qs.set('entityType', params.entityType.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return httpClient.get(`/audit-logs/events/export${suffix}`);
  },
  verifyAuditIntegrity: () => httpClient.get('/audit-logs/integrity'),
  mySessions: () => httpClient.get('/sessions'),
  revokeSession: (sessionId: string) =>
    httpClient.request(`/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }),
});
