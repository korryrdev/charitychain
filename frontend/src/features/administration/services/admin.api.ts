import { httpClient } from '../../../services/httpClient';

type JsonRecord = Record<string, unknown>;

export const adminApi = Object.freeze({
  overview: () => httpClient.get('/administration/overview'),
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
  universityRecord: (studentId: string) =>
    httpClient.get(`/university-records/${encodeURIComponent(studentId)}`),
  inventoryCategories: () => httpClient.get('/inventory/categories'),
  createInventoryCategory: (payload: JsonRecord) => httpClient.post('/inventory/categories', payload),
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
