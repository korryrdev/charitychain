import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../../../components/common/Button';
import { httpClient } from '../../../services/httpClient';
import { PaymentMethodSelector } from './PaymentMethodSelector';
import {
  normalizeKenyanPhoneNumber,
  PAYMENT_METHODS,
  SUPPORTED_CURRENCIES,
  validateDonation,
  type SupportedCurrency,
} from '../validation/donation.schema';

const KES_SUGGESTED_AMOUNTS = [500, 1000, 2500, 5000];
const GLOBAL_SUGGESTED_AMOUNTS = [10, 25, 50, 100];

const DEFAULT_FX_RATES: Record<SupportedCurrency, number> = {
  KES: 1,
  USD: 129.5,
  EUR: 139.86,
  GBP: 164.47,
};

// Donors no longer choose a purpose: every online gift goes to the central pool. The backend
// still requires the field, so it is always sent explicitly.
const DONATION_PURPOSE = 'UNRESTRICTED';

export type DonationFormValues = {
  amount: number;
  currency: SupportedCurrency;
  channel: string;
  phoneNumber: string | null;
  purpose: string;
};

export interface DonationFormProps {
  onSubmit: (values: DonationFormValues) => void | Promise<unknown>;
  pending?: boolean;
}

export function DonationForm({ onSubmit, pending = false }: DonationFormProps) {
  const [values, setValues] = useState<{
    amount: string;
    currency: SupportedCurrency;
    channel: string;
    phoneNumber: string;
  }>({
    amount: '',
    currency: 'KES',
    channel: 'MPESA_STK',
    phoneNumber: '',
  });
  const [fxRates, setFxRates] = useState<Record<SupportedCurrency, number>>(DEFAULT_FX_RATES);
  const [fxSource, setFxSource] = useState<string>('OFFLINE_FALLBACK');
  const [isBankCheckoutReady, setIsBankCheckoutReady] = useState<boolean>(true);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    httpClient
      .get<{ rates?: Record<string, number>; source?: string; bankCheckoutReady?: boolean }>('/public/fx-rates')
      .then((res) => {
        if (cancelled) return;
        if (res?.rates) {
          setFxRates({
            KES: Number(res.rates.KES) || 1,
            USD: Number(res.rates.USD) || DEFAULT_FX_RATES.USD,
            EUR: Number(res.rates.EUR) || DEFAULT_FX_RATES.EUR,
            GBP: Number(res.rates.GBP) || DEFAULT_FX_RATES.GBP,
          });
        }
        if (res?.source) setFxSource(res.source);
        if (typeof res?.bankCheckoutReady === 'boolean') {
          setIsBankCheckoutReady(res.bankCheckoutReady);
        }
      })
      .catch(() => {
        // Retain deterministic fallback rates if the FX endpoint is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const allErrors = validateDonation({ ...values, purpose: DONATION_PURPOSE });
  const visibleErrors: Record<string, string> = {};
  for (const [field, msg] of Object.entries(allErrors)) {
    if (submitted || touched[field]) {
      visibleErrors[field] = msg;
    }
  }

  const update = (field: keyof typeof values, value: string) =>
    setValues((current) => ({ ...current, [field]: value }));

  const handleChannelChange = (nextChannel: string) => {
    setValues((current) => ({
      ...current,
      channel: nextChannel,
      currency:
        nextChannel === 'MPESA_STK' || nextChannel === 'MPESA_PAYBILL'
          ? 'KES'
          : current.currency,
    }));
  };

  const markTouched = (field: string) =>
    setTouched((current) => (current[field] ? current : { ...current, [field]: true }));

  const selectedMethod =
    PAYMENT_METHODS.find((method) => method.value === values.channel) ?? PAYMENT_METHODS[0];
  const numericAmount = Number(values.amount);
  const hasValidAmount = Number.isFinite(numericAmount) && numericAmount > 0;
  const activeRate = fxRates[values.currency] ?? 1;
  const estimatedKes = hasValidAmount ? Number((numericAmount * activeRate).toFixed(2)) : 0;
  const suggestedAmounts =
    values.currency === 'KES' ? KES_SUGGESTED_AMOUNTS : GLOBAL_SUGGESTED_AMOUNTS;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (!Object.keys(allErrors).length) {
      try {
        await onSubmit({
          ...values,
          phoneNumber:
            values.channel === 'MPESA_STK'
              ? normalizeKenyanPhoneNumber(values.phoneNumber)
              : values.phoneNumber,
          amount: Number(values.amount),
          purpose: DONATION_PURPOSE,
        });
      } catch {
        // The donation hook already holds the failure and the page shows it; catching here only
        // stops a rejected submit from surfacing as an unhandled promise rejection.
      }
    }
  };

  return (
    <form className="donation-form donation-form--refined" noValidate onSubmit={submit}>
      <section className="donation-form__section">
        <div className="donation-form__heading">
          <span>1</span>
          <div>
            <h2>Select payment method</h2>
            <p>
              Give from Kenya via M-Pesa or globally via Visa, Mastercard, or international bank
              transfer—without needing crypto wallets.
            </p>
          </div>
        </div>
        <PaymentMethodSelector
          value={values.channel}
          onChange={handleChannelChange}
          error={visibleErrors.channel}
          bankCheckoutReady={isBankCheckoutReady}
        />

        {values.channel === 'MPESA_STK' && (
          <div className="form-field cc-donate-phone-field">
            <label htmlFor="donation-phone">M-Pesa phone number</label>
            <small id="donation-phone-hint" className="form-field__hint">
              Enter a Kenyan mobile number as 07…, 01…, 254…, or +254….
            </small>
            <input
              id="donation-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              value={values.phoneNumber}
              onChange={(event) => update('phoneNumber', event.target.value.trim())}
              onBlur={() => markTouched('phoneNumber')}
              placeholder="07XX XXX XXX"
              aria-invalid={Boolean(visibleErrors.phoneNumber)}
              aria-describedby={
                visibleErrors.phoneNumber
                  ? 'donation-phone-hint donation-phone-error'
                  : 'donation-phone-hint'
              }
            />
            {visibleErrors.phoneNumber && (
              <p id="donation-phone-error" className="form-error" role="alert">
                {visibleErrors.phoneNumber}
              </p>
            )}
          </div>
        )}

        {values.channel === 'MPESA_PAYBILL' && (
          <div className="cc-donate-channel-note" role="note">
            <strong>{selectedMethod.label} instructions</strong>
            <p>
              Continuing generates your private <code>MAL-…</code> payment reference so Safaricom
              Paybill callbacks reconcile this exact contribution automatically.
            </p>
          </div>
        )}

        {values.channel === 'BANK' && (
          <div className="cc-donate-channel-note" role="note">
            <strong>{selectedMethod.label} &amp; global FX</strong>
            <p>
              Choose your preferred card currency below. Foreign amounts are quoted transparently in
              KES using{' '}
              {fxSource === 'CHAINLINK_FEED'
                ? 'the live Chainlink USD/KES feed'
                : 'the Chainlink FX oracle fallback'}
              .
            </p>
          </div>
        )}
      </section>

      <section className="donation-form__section">
        <div className="donation-form__heading">
          <span>2</span>
          <div>
            <h2>Choose your amount</h2>
            <p>Your contribution is recorded only after provider confirmation and reconciliation.</p>
          </div>
        </div>

        {values.channel === 'BANK' && (
          <div className="form-field cc-donate-currency-field">
            <label htmlFor="donation-currency">Contribution currency</label>
            <select
              id="donation-currency"
              value={values.currency}
              onChange={(event) => {
                update('currency', event.target.value as SupportedCurrency);
                markTouched('currency');
              }}
            >
              {SUPPORTED_CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code === 'KES'
                    ? 'KES — Kenyan Shilling'
                    : code === 'USD'
                      ? 'USD — US Dollar ($)'
                      : code === 'EUR'
                        ? 'EUR — Euro (€)'
                        : 'GBP — British Pound (£)'}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="donation-amount-field">
          <label htmlFor="donation-amount">Contribution amount ({values.currency})</label>
          <div>
            <b aria-hidden="true">{values.currency}</b>
            <input
              id="donation-amount"
              type="number"
              min={1}
              max={10000000}
              step={values.currency === 'KES' ? 1 : 0.01}
              required
              inputMode="decimal"
              value={values.amount}
              onChange={(event) => update('amount', event.target.value)}
              onBlur={() => markTouched('amount')}
              placeholder="0"
              aria-invalid={Boolean(visibleErrors.amount)}
              aria-describedby={visibleErrors.amount ? 'donation-amount-error' : undefined}
            />
          </div>
        </div>
        {visibleErrors.amount && (
          <p id="donation-amount-error" className="form-error" role="alert">
            {visibleErrors.amount}
          </p>
        )}
        <div className="suggested-amounts" aria-label="Suggested contribution amounts">
          {suggestedAmounts.map((amount) => (
            <button
              type="button"
              key={amount}
              className={Number(values.amount) === amount ? 'is-selected' : ''}
              onClick={() => {
                update('amount', String(amount));
                markTouched('amount');
              }}
            >
              {values.currency} {amount.toLocaleString()}
            </button>
          ))}
        </div>
      </section>

      <div className="donation-form__submit">
        <div className="cc-donate-review">
          <strong>Review details and charges</strong>
          <dl className="cc-donate-review__summary">
            <div>
              <dt>Amount</dt>
              <dd>
                {hasValidAmount
                  ? `${values.currency} ${numericAmount.toLocaleString()}`
                  : 'Enter amount'}
              </dd>
            </div>
            {values.currency !== 'KES' && (
              <div>
                <dt>Chainlink FX equivalent</dt>
                <dd>
                  {hasValidAmount
                    ? `KES ${estimatedKes.toLocaleString()} (1 ${values.currency} = ${activeRate})`
                    : `1 ${values.currency} = KES ${activeRate}`}
                </dd>
              </div>
            )}
            <div>
              <dt>Method</dt>
              <dd>{selectedMethod.label}</dd>
            </div>
            <div>
              <dt>Platform fee</dt>
              <dd>{values.currency} 0 (standard provider fees apply)</dd>
            </div>
          </dl>
          <p>
            You will receive a private tracking ID. If you ever need a verification secret, generate
            a new one from Donation history.
          </p>
        </div>
        <Button type="submit" loading={pending}>
          Continue to payment
        </Button>
      </div>
    </form>
  );
}
