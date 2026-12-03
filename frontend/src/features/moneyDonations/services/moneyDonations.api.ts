import { mapResponseError } from '../../../services/errorMapper';
import { httpClient, type HttpClient } from '../../../services/httpClient';
import { createRequestId } from '../../../services/requestId';

const defaultApiBaseUrl: string = import.meta.env?.VITE_API_BASE_URL ?? '/api/v1';

async function fetchPdfDocument(path: string, fallbackFilename: string) {
  const response = await fetch(`${defaultApiBaseUrl}${path}`, {
    method: 'GET',
    credentials: 'include',
    headers: {
      accept: 'application/pdf',
      'x-request-id': createRequestId(),
    },
  });
  if (!response.ok) throw await mapResponseError(response);
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || fallbackFilename;
  const blob = await response.blob();
  return { blob, filename };
}

export function createMoneyDonationsApi(client: Pick<HttpClient, 'request' | 'get'> = httpClient) {
  return Object.freeze({
    create: (input: Record<string, unknown>) =>
      client.request('/donations', {
        method: 'POST',
        body: input,
        headers: { 'idempotency-key': crypto.randomUUID() },
      }),
    listMine: (query: string = '') => client.get(`/donations${query}`),
    get: (id: string) => client.get(`/donations/${id}`),
    receipt: (id: string) => client.get(`/donations/${id}/receipt`),
    downloadReceiptPdf: (id: string, receiptNumber?: string) =>
      fetchPdfDocument(
        `/donations/${id}/receipt?format=pdf`,
        `${receiptNumber || `receipt-${id}`}.pdf`
      ),
    downloadStatementPdf: (status?: string) => {
      const params = new URLSearchParams({ format: 'pdf' });
      if (status && status !== 'ALL') {
        params.set('status', status);
      }
      return fetchPdfDocument(
        `/donations/statement?${params.toString()}`,
        `charitychain-donor-statement-${new Date().toISOString().slice(0, 10)}.pdf`
      );
    },
    verifyReceipt: (id: string) => client.get(`/donations/${id}/receipt/verify`),
    // Reveal-once: the response carries the new secret and it cannot be fetched again.
    reissueVerificationSecret: (id: string) =>
      client.request(`/donations/${id}/verification-secret`, { method: 'POST' }),
  });
}

export const moneyDonationsApi = createMoneyDonationsApi();
