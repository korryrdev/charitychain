import { httpClient, type HttpClient } from '../../../services/httpClient';

export function createPaymentsApi(client: Pick<HttpClient, 'get' | 'post'> = httpClient) {
  return Object.freeze({
    initiate: (input: Record<string, unknown>) =>
      client.post('/payments', input, {
        headers: { 'idempotency-key': crypto.randomUUID() },
      }),
    refresh: (paymentId: string) => client.post(`/payments/${paymentId}/refresh`, {}),
    sandboxComplete: (
      paymentId: string,
      input: { outcome?: 'SUCCEEDED' | 'FAILED'; cardLast4?: string; cardBrand?: string } = {}
    ) => client.post(`/payments/${paymentId}/sandbox-complete`, input),
    listForDonation: (donationId: string) =>
      client.get(`/payments/donation/${donationId}/history`),
  });
}

export const paymentsApi = createPaymentsApi();
