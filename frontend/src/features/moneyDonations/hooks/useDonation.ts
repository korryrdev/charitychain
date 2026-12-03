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
  sandboxComplete?: (
    paymentId: string,
    input?: { outcome?: 'SUCCEEDED' | 'FAILED'; cardLast4?: string; cardBrand?: string }
  ) => Promise<Record<string, any>>;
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
        nextPayment = refreshed.payment;
      }
      const { donation } = await api.get(donationId);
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

  const completeSandboxPayment = useCallback(
    async ({
      outcome = 'SUCCEEDED',
      cardLast4 = '4242',
      cardBrand = 'VISA'
    }: { outcome?: 'SUCCEEDED' | 'FAILED'; cardLast4?: string; cardBrand?: string } = {}) => {
      if (!paymentId || !donationId || !payments.sandboxComplete || !api.get) return;
      setState((current) =>
        current.donation?.id === donationId
          ? { ...current, checkingStatus: true, statusError: null }
          : current
      );
      try {
        const completed = await payments.sandboxComplete(paymentId, {
          outcome,
          cardLast4,
          cardBrand
        });
        const { donation } = await api.get(donationId);
        setState((current) =>
          current.donation?.id === donationId
            ? {
                ...current,
                payment: completed.payment,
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
                statusError: getErrorMessage(error, 'Unable to complete card checkout.'),
              }
            : current
        );
      }
    },
    [api, donationId, paymentId, payments]
  );

  const reset = useCallback(() => {
    setState(initialState);
  }, []);
  return { ...state, create, refreshStatus, completeSandboxPayment, reset };
}
