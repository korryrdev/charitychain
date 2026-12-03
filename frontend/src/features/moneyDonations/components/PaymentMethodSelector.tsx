import { PAYMENT_METHODS } from '../validation/donation.schema';

export interface PaymentMethodSelectorProps {
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  bankCheckoutReady?: boolean;
}

export function PaymentMethodSelector({
  value,
  onChange,
  error,
  bankCheckoutReady = true,
}: PaymentMethodSelectorProps) {
  return (
    <fieldset className="payment-method-selector">
      <legend>Payment method</legend>
      {PAYMENT_METHODS.map((method) => {
        const disabled = method.value === 'BANK' && !bankCheckoutReady;
        return (
          <label
            key={method.value}
            className={`${value === method.value ? 'is-selected' : ''}${disabled ? ' is-disabled' : ''}`}
          >
            <input
              type="radio"
              name="channel"
              value={method.value}
              checked={value === method.value}
              disabled={disabled}
              onChange={(event) => onChange(event.target.value)}
            />
            <span>
              <strong>{method.label}</strong>
              <small>
                {disabled
                  ? 'Paystack card checkout requires BANK_API_KEY configuration in backend environment.'
                  : method.hint}
              </small>
            </span>
          </label>
        );
      })}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
