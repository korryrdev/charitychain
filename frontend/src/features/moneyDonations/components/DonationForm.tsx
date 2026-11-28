import { useState, type FormEvent } from 'react';
import { Button } from '../../../components/common/Button';
import { PaymentMethodSelector } from './PaymentMethodSelector';
import {
  normalizeKenyanPhoneNumber,
  PAYMENT_METHODS,
  validateDonation,
} from '../validation/donation.schema';

const suggestedAmounts = [500, 1000, 2500, 5000];

const purposeLabels: Record<string, string> = {
  UNRESTRICTED: 'Where support is most needed',
  TUITION: 'Tuition support',
  UPKEEP: 'Upkeep support',
};

export type DonationFormValues = {
  amount: number;
  channel: string;
  phoneNumber: string | null;
  purpose: string;
  purposeReference?: string;
};

export interface DonationFormProps {
  onSubmit: (values: DonationFormValues) => void | Promise<unknown>;
  pending?: boolean;
}

export function DonationForm({ onSubmit, pending = false }: DonationFormProps) {
  const [values, setValues] = useState({
    amount: '',
    channel: 'MPESA_STK',
    phoneNumber: '',
    purpose: 'UNRESTRICTED',
    purposeReference: '',
  });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);

  const allErrors = validateDonation(values);
  const visibleErrors: Record<string, string> = {};
  for (const [field, msg] of Object.entries(allErrors)) {
    if (submitted || touched[field]) {
      visibleErrors[field] = msg;
    }
  }

  const update = (field: keyof typeof values, value: string) =>
    setValues((current) => ({ ...current, [field]: value }));

  const markTouched = (field: string) =>
    setTouched((current) => (current[field] ? current : { ...current, [field]: true }));

  const selectedMethod =
    PAYMENT_METHODS.find((method) => method.value === values.channel) ?? PAYMENT_METHODS[0];
  const numericAmount = Number(values.amount);
  const hasValidAmount = Number.isFinite(numericAmount) && numericAmount > 0;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (!Object.keys(allErrors).length) {
      await onSubmit({
        ...values,
        phoneNumber:
          values.channel === 'MPESA_STK'
            ? normalizeKenyanPhoneNumber(values.phoneNumber)
            : values.phoneNumber,
        amount: Number(values.amount),
        purposeReference: values.purposeReference.trim() || undefined,
      });
    }
  };

  return (
    <form className="donation-form donation-form--refined" noValidate onSubmit={submit}>
      <section className="donation-form__section">
        <div className="donation-form__heading">
          <span>1</span>
          <div>
            <h2>Choose your amount</h2>
            <p>Your contribution is recorded only after provider confirmation and reconciliation.</p>
          </div>
        </div>
        <div className="donation-amount-field">
          <label htmlFor="donation-amount">Contribution amount (KES)</label>
          <div>
            <b aria-hidden="true">KES</b>
            <input
              id="donation-amount"
              type="number"
              min={1}
              max={10000000}
              step={1}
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
              KES {amount.toLocaleString()}
            </button>
          ))}
        </div>
      </section>

      <section className="donation-form__section">
        <div className="donation-form__heading">
          <span>2</span>
          <div>
            <h2>Select payment method</h2>
            <p>Use normal fiat payments only; a secure tracking record is created for every request.</p>
          </div>
        </div>
        <PaymentMethodSelector
          value={values.channel}
          onChange={(value) => update('channel', value)}
          error={visibleErrors.channel}
        />
        {values.channel === 'MPESA_STK' ? (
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
        ) : (
          <div className="cc-donate-channel-note" role="note">
            <strong>{selectedMethod.label} instructions</strong>
            <p>
              Continuing generates your private <code>MAL-…</code> payment reference so Safaricom Paybill or bank callbacks reconcile this exact contribution automatically.
            </p>
          </div>
        )}
      </section>

      <section className="donation-form__section">
        <div className="donation-form__heading">
          <span>3</span>
          <div>
            <h2>Direct your support</h2>
            <p>You may give to the central pool or select a support category.</p>
          </div>
        </div>
        <div className="donation-purpose-grid">
          <label htmlFor="donation-purpose">
            <span>Support purpose</span>
            <select
              id="donation-purpose"
              value={values.purpose}
              onChange={(event) => update('purpose', event.target.value)}
            >
              <option value="UNRESTRICTED">Where support is most needed</option>
              <option value="TUITION">Tuition support</option>
              <option value="UPKEEP">Upkeep support</option>
            </select>
          </label>
          <label htmlFor="purpose-reference">
            <span>Optional reference</span>
            <input
              id="purpose-reference"
              value={values.purposeReference}
              onChange={(event) => update('purposeReference', event.target.value)}
              placeholder="Campaign or approved reference"
            />
          </label>
        </div>
        {visibleErrors.purpose && (
          <p className="form-error" role="alert">
            {visibleErrors.purpose}
          </p>
        )}
      </section>

      <div className="donation-form__submit">
        <div className="cc-donate-review">
          <strong>Review details and charges</strong>
          <dl className="cc-donate-review__summary">
            <div>
              <dt>Amount</dt>
              <dd>{hasValidAmount ? `KES ${numericAmount.toLocaleString()}` : 'Enter amount'}</dd>
            </div>
            <div>
              <dt>Method</dt>
              <dd>{selectedMethod.label}</dd>
            </div>
            <div>
              <dt>Purpose</dt>
              <dd>{purposeLabels[values.purpose] ?? values.purpose}</dd>
            </div>
            <div>
              <dt>Platform fee</dt>
              <dd>KES 0 (standard carrier/bank fees apply)</dd>
            </div>
          </dl>
          <p>
            You will receive a private tracking ID and verification secret. Keep them secure.
          </p>
        </div>
        <Button type="submit" loading={pending}>
          Continue to payment
        </Button>
      </div>
    </form>
  );
}
