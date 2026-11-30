export type SettlementState = 'pending' | 'succeeded' | 'failed';

const pendingPaymentStatuses = new Set(['INITIATED', 'SUBMITTED', 'PENDING']);
const failedPaymentStatuses = new Set(['FAILED', 'CANCELLED']);
const pendingDonationStatuses = new Set(['CREATED', 'PAYMENT_REQUESTED', 'PROVIDER_PENDING']);
const successfulDonationStatuses = new Set(['CONFIRMED', 'RECONCILED']);

/**
 * Collapses the donation + payment records into one of three UI states.
 *
 * Success is matched positively, and any status we do not recognise falls through to
 * 'failed'. That way an unexpected terminal status (for example an expired prompt) can
 * never be shown to a donor as "Thank you for your contribution".
 */
export function getSettlementState(
  donation: { status?: string | null },
  payment: { id?: string | null; status?: string | null } | null | undefined,
  startError?: string | null
): SettlementState {
  const donationStatus = donation.status ?? '';
  const paymentStatus = payment?.status ?? '';

  if (startError) return 'failed';
  if (failedPaymentStatuses.has(paymentStatus) || donationStatus === 'FAILED') return 'failed';
  if (successfulDonationStatuses.has(donationStatus)) return 'succeeded';
  if (
    (Boolean(payment?.id) && pendingPaymentStatuses.has(paymentStatus)) ||
    pendingDonationStatuses.has(donationStatus)
  ) {
    return 'pending';
  }
  return 'failed';
}
