import { httpClient } from '../../../services/httpClient';

const basePath = '/physical-donations';
const declarationsPath = '/physical-declarations';

// Clerk-facing operations. A donor declaration never creates stock or a
// financial record; the clerk records actual receipt before confirmation.
export const physicalDonationsApi = Object.freeze({
  list: () => httpClient.get(basePath),
  goodsCatalog: () => httpClient.get('/inventory/goods-catalog'),
  get: (id: string) => httpClient.get(`${basePath}/${id}`),
  recordByClerk: (payload: Record<string, unknown>) =>
    httpClient.post(basePath, payload, {
      headers: { 'idempotency-key': crypto.randomUUID() },
    }),
  submitForConfirmation: (id: string) => httpClient.post(`${basePath}/${id}/submit`),
  inspect: (id: string, payload: Record<string, unknown>) => httpClient.post(`${basePath}/${id}/inspect`, payload),
  addCashDeposit: (id: string, payload: Record<string, unknown>) =>
    httpClient.post(`${basePath}/${id}/cash-deposits`, payload, {
      headers: { 'idempotency-key': crypto.randomUUID() },
    }),
  requestDonorConfirmation: (donationId: string) => httpClient.post(`/confirmations/physical-donations/${donationId}`),
  // Donor declarations: a donor lists what they plan to bring; the clerk verifies it into a real
  // receipt (which the donor must still confirm). A declaration never creates stock or a record.
  declare: (payload: Record<string, unknown>) =>
    httpClient.post(declarationsPath, payload, {
      headers: { 'idempotency-key': crypto.randomUUID() },
    }),
  declarations: (filters: { search?: string; status?: 'OPEN' | 'VERIFIED' | 'REJECTED' | 'CANCELLED' | 'ALL'; page?: number; pageSize?: number } = {}) => {
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.status) params.set('status', filters.status);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
    const text = params.toString();
    return httpClient.get(`${declarationsPath}${text ? `?${text}` : ''}`);
  },
  verifyDeclaration: (id: string, payload: Record<string, unknown> = {}) =>
    httpClient.post(`${declarationsPath}/${id}/verify`, payload),
  rejectDeclaration: (id: string, reason: string) =>
    httpClient.post(`${declarationsPath}/${id}/reject`, { reason }),
  respondToConfirmation: (payload: Record<string, unknown>) =>
    httpClient.post('/public/confirmations/respond', payload),
});
