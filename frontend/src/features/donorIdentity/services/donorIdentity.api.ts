import { httpClient, type HttpClient } from '../../../services/httpClient';

export function createDonorIdentityApi(client: Pick<HttpClient, 'get' | 'post' | 'request'> = httpClient) {
  return Object.freeze({
    mine: () => client.get('/donors/me'),
    dashboard: () => client.get('/donor/dashboard'),
    claimReceipt: (payload: { receiptCode: string; donorIdentity?: string }) =>
      client.post('/donor/claim', payload),
    requestAlias: (alias: string) => client.post('/donors/me/alias', { alias }),
    updatePublicSettings: (settings: Record<string, unknown>) =>
      client.request('/public-profile/me', { method: 'PATCH', body: settings }),
    updatePortalSettings: (settings: Record<string, unknown>) =>
      client.request('/donor/settings', { method: 'PATCH', body: settings }),
  });
}

export const donorIdentityApi = createDonorIdentityApi();
