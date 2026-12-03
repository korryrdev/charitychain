export const SUPPORTED_CURRENCIES = Object.freeze(['KES', 'USD', 'EUR', 'GBP'] as const);
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const PAYMENT_METHODS = Object.freeze([
  {
    value: 'MPESA_STK',
    label: 'M-Pesa STK Push',
    hint: 'Confirm the prompt on your Kenyan mobile phone (KES).'
  },
  {
    value: 'MPESA_PAYBILL',
    label: 'M-Pesa Paybill',
    hint: 'Use the payment reference issued for the donation (KES).'
  },
  {
    value: 'BANK',
    label: 'International Card / Bank',
    hint: 'Give globally with Visa, Mastercard, or bank transfer (USD, EUR, GBP, KES).'
  }
] as const);

export function normalizeKenyanPhoneNumber(value: unknown): string | null {
  const phoneNumber = String(value ?? '').trim().replace(/[\s().-]/g, '');
  if (/^0[17]\d{8}$/.test(phoneNumber)) return `254${phoneNumber.slice(1)}`;
  if (/^\+?254[17]\d{8}$/.test(phoneNumber)) return phoneNumber.replace(/^\+/, '');
  return null;
}

export function validateDonation(values: Record<string, unknown>): Record<string, string> {
  const errors: Record<string, string> = {};
  const amount = Number(values.amount);
  const currency = String(values.currency ?? 'KES').toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0)
    errors.amount = 'Enter a contribution amount greater than zero.';
  if (amount > 10_000_000) errors.amount = 'The maximum online contribution is 10,000,000.';
  if (!PAYMENT_METHODS.some((method) => method.value === values.channel))
    errors.channel = 'Choose a supported payment method.';
  if (!SUPPORTED_CURRENCIES.includes(currency as SupportedCurrency))
    errors.currency = 'Choose a supported currency (KES, USD, EUR, or GBP).';
  if (
    (values.channel === 'MPESA_STK' || values.channel === 'MPESA_PAYBILL') &&
    currency !== 'KES'
  ) {
    errors.currency = 'M-Pesa channels only accept KES. Choose International Card / Bank for foreign currencies.';
  }
  if (values.channel === 'MPESA_STK' && !normalizeKenyanPhoneNumber(values.phoneNumber))
    errors.phoneNumber = 'Enter a valid Kenyan mobile number, such as 0712345678 or +254712345678.';
  if (!['UNRESTRICTED', 'TUITION', 'UPKEEP'].includes(String(values.purpose ?? '')))
    errors.purpose = 'Choose a support purpose.';
  return errors;
}
