import { useCallback, useState } from 'react';
import { getErrorMessage } from '../../../services/errorMapper';
import { moneyDonationsApi } from '../services/moneyDonations.api';
import { paymentsApi } from '../services/payments.api';

export interface DonationHookState {
  pending: boolean;
  donation: Record<string, any> | null;
  payment: Record<string, any> | null;
  checkingStatus: boolean;
  statusError: string | null;
  error: string | null;
}

export interface DonationHookApi {
  create: (input: Record<string, unknown>) => Promise<Record<string, any>>;
  get?: (id: string) => Promise<Record<string, any>>;
}

export interface PaymentsHookApi {
  initiate: (input: Record<string, unknown>) => Promise<Record<string, any>>;
  refresh?: (paymentId: string) => Promise<Record<string, any>>;
  verifyReference?: (reference: string) => Promise<Record<string, any>>;
}

const PAYSTACK_CACHE_PREFIX = 'cc_paystack_checkout:';

function cachePaystackCheckout(reference: string | undefined, payment: Record<string, any> | null) {
  if (!reference || !payment?.checkoutUrl || typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(
      `${PAYSTACK_CACHE_PREFIX}${reference}`,
      JSON.stringify({
        checkoutUrl: payment.checkoutUrl,
        fxQuote: payment.fxQuote ?? null,
      })
    );
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

function readCachedPaystackCheckout(reference: string) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage?.getItem(`${PAYSTACK_CACHE_PREFIX}${reference}`);
    return raw ? (JSON.parse(raw) as { checkoutUrl?: string; fxQuote?: Record<string, any> | null }) : null;
  } catch {
    return null;
  }
}

function clearCachedPaystackCheckout(reference: string | undefined) {
  if (!reference || typeof window === 'undefined') return;
  try {
    window.sessionStorage?.removeItem(`${PAYSTACK_CACHE_PREFIX}${reference}`);
  } catch {
    // Ignore storage errors.
  }
}

const initialState: DonationHookState = {
  pending: false,
  donation: null,
  payment: null,
  checkingStatus: false,
  statusError: null,
  error: null,
};

export function useDonation(
  api: DonationHookApi = moneyDonationsApi,
  payments: PaymentsHookApi = paymentsApi,
) {
  const [state, setState] = useState<DonationHookState>(initialState);
  const create = useCallback(
    async (input: Record<string, any>) => {
      setState({ ...initialState, pending: true });
      let response: Record<string, any> | undefined;
      try {
        const { phoneNumber, ...donationInput } = input;
        const requiresPaymentSession =
          donationInput.channel === 'MPESA_STK' || donationInput.channel === 'BANK';
        response = await api.create(donationInput);
        setState({
          pending: requiresPaymentSession,
          donation: response.donation,
          payment: null,
          checkingStatus: false,
          statusError: null,
          error: null
        });
        let payment: Record<string, any> | null = null;
        if (donationInput.channel === 'MPESA_STK') {
          payment = (await payments.initiate({ donationId: response.donation.id, phoneNumber })).payment;
        } else if (donationInput.channel === 'BANK') {
          const returnUrl =
            typeof window !== 'undefined' && window.location?.origin
              ? `${window.location.origin}/donor/donate`
              : undefined;
          payment = (
            await payments.initiate({
              donationId: response.donation.id,
              ...(returnUrl ? { returnUrl } : {})
            })
          ).payment;
          cachePaystackCheckout(payment?.providerRequestId || response.donation.trackingId, payment);
        }
        const updatedDonation =
          payment && response.donation?.status === 'CREATED'
            ? { ...response.donation, status: 'PAYMENT_REQUESTED' }
            : response.donation;
        // The creation response also carries the first verification secret. The donor flow never
        // shows it (it is reissued from Donation history), so it is dropped here instead of being
        // held in state or handed back to callers.
        const { verificationSecret: _discardedSecret, ...safeResponse } = response;
        const result = { ...safeResponse, donation: updatedDonation, payment };
        setState({
          pending: false,
          donation: updatedDonation,
          payment,
          checkingStatus: false,
          statusError: null,
          error: null
        });
        return result;
      } catch (error: unknown) {
        setState({
          pending: false,
          donation: response?.donation ?? null,
          payment: null,
          checkingStatus: false,
          statusError: null,
          error: getErrorMessage(error, 'Unable to start donation.')
        });
        throw error;
      }
    },
    [api, payments]
  );

  const paymentId = state.payment?.id;
  const donationId = state.donation?.id;
  const channel = state.donation?.channel;
  const refreshStatus = useCallback(async () => {
    if (!donationId || !api.get) return;
    const canRefreshPayment = Boolean(
      paymentId && payments.refresh && (!channel || channel === 'MPESA_STK' || channel === 'BANK')
    );
    setState((current) =>
      current.donation?.id === donationId
        ? { ...current, checkingStatus: true, statusError: null }
        : current
    );
    try {
      let nextPayment = state.payment;
      if (canRefreshPayment && paymentId && payments.refresh) {
        const refreshed = await payments.refresh(paymentId);
        nextPayment = {
          ...(state.payment?.checkoutUrl ? { checkoutUrl: state.payment.checkoutUrl } : {}),
          ...(state.payment?.fxQuote ? { fxQuote: state.payment.fxQuote } : {}),
          ...refreshed.payment,
        };
      }
      const { donation } = await api.get(donationId);
      if (donation?.status === 'RECONCILED' || donation?.status === 'CONFIRMED' || donation?.status === 'FAILED') {
        clearCachedPaystackCheckout(donation?.trackingId);
      }
      setState((current) =>
        current.donation?.id === donationId
          ? {
              ...current,
              payment: nextPayment,
              donation,
              checkingStatus: false,
              statusError: null,
            }
          : current
      );
    } catch (error: unknown) {
      setState((current) =>
        current.donation?.id === donationId
          ? {
              ...current,
              checkingStatus: false,
              statusError: getErrorMessage(error, 'Unable to refresh payment status.'),
            }
          : current
      );
    }
  }, [api, channel, donationId, paymentId, payments, state.payment]);

  const verifyReturnedReference = useCallback(
    async (reference: string) => {
      if (!reference || !payments.verifyReference) return;
      setState((current) => ({
        ...current,
        pending: false,
        checkingStatus: true,
        statusError: null,
        error: null,
      }));
      try {
        const res = await payments.verifyReference(reference);
        const cached = readCachedPaystackCheckout(reference);
        const nextDonation = res.donation ?? null;
        const nextPayment = res.payment
          ? {
              ...(cached?.checkoutUrl ? { checkoutUrl: cached.checkoutUrl } : {}),
              ...(cached?.fxQuote ? { fxQuote: cached.fxQuote } : {}),
              ...res.payment,
            }
          : null;
        if (
          nextDonation?.status === 'RECONCILED' ||
          nextDonation?.status === 'CONFIRMED' ||
          nextDonation?.status === 'FAILED'
        ) {
          clearCachedPaystackCheckout(reference);
        }
        setState({
          pending: false,
          donation: nextDonation,
          payment: nextPayment,
          checkingStatus: false,
          statusError: null,
          error: null,
        });
      } catch (error: unknown) {
        setState((current) => ({
          ...current,
          pending: false,
          checkingStatus: false,
          error: getErrorMessage(error, 'Unable to verify returned Paystack payment.'),
        }));
      }
    },
    [payments]
  );

  const reset = useCallback(() => {
    setState(initialState);
  }, []);
  return { ...state, create, refreshStatus, verifyReturnedReference, reset };
}
