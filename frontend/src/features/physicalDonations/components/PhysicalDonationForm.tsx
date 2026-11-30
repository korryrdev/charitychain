import { useMemo, useState, type FormEvent } from 'react';
import { DonationLineEditor, type GoodsCatalogItem } from './DonationLineEditor';
import {
  createDonationLine,
  normalisePhysicalDonation,
  validatePhysicalDonationDeclaration,
  type PhysicalDonationValidationErrors,
} from '../validation/physicalDonation.schema';

export type NormalisedPhysicalDonation = ReturnType<typeof normalisePhysicalDonation>;

export interface PhysicalDonationFormProps {
  defaultName?: string;
  defaultPhone?: string;
  onDeclared: (declaration: NormalisedPhysicalDonation) => void;
  catalog?: GoodsCatalogItem[];
  catalogLoading?: boolean;
}

export function PhysicalDonationForm({
  defaultName = '',
  defaultPhone = '',
  onDeclared,
  catalog = [],
  catalogLoading = false,
}: PhysicalDonationFormProps) {
  const initial = useMemo(
    () => ({
      donorName: defaultName,
      donorPhone: defaultPhone,
      kind: 'GOODS',
      lines: [createDonationLine()],
    }),
    [defaultName, defaultPhone]
  );
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<PhysicalDonationValidationErrors>({});

  const update = <K extends keyof typeof values>(field: K, value: (typeof values)[K]) =>
    setValues((current) => ({ ...current, [field]: value }));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors = validatePhysicalDonationDeclaration(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    onDeclared(normalisePhysicalDonation(values));
  };

  return (
    <form className="physical-donation-form" onSubmit={submit} noValidate>
      <div className="form-grid">
        <label>
          Your name
          <input
            value={values.donorName}
            onChange={(event) => update('donorName', event.target.value)}
            autoComplete="name"
            required
            aria-invalid={Boolean(errors.donorName) || undefined}
          />
          {errors.donorName && <small role="alert">{errors.donorName}</small>}
        </label>
        <label>
          Phone for SMS confirmation
          <input
            value={values.donorPhone}
            onChange={(event) => update('donorPhone', event.target.value)}
            placeholder="2547XXXXXXXX"
            inputMode="tel"
            autoComplete="tel"
            required
            aria-invalid={Boolean(errors.donorPhone) || undefined}
          />
          {errors.donorPhone && <small role="alert">{errors.donorPhone}</small>}
        </label>
        <label>
          Donation type
          <select
            value={values.kind}
            onChange={(event) => update('kind', event.target.value)}
            aria-invalid={Boolean(errors.kind) || undefined}
          >
            <option value="GOODS">Goods only</option>
            <option value="CASH">Cash only</option>
            <option value="MIXED">Goods and cash</option>
          </select>
          {errors.kind && <small role="alert">{errors.kind}</small>}
        </label>
      </div>
      <DonationLineEditor
        lines={values.lines}
        errors={errors.lineErrors}
        onChange={(lines) => update('lines', lines)}
        catalog={catalog}
        catalogLoading={catalogLoading}
      />
      {errors.lines && (
        <p className="form-error" role="alert">
          {errors.lines}
        </p>
      )}
      <button className="cc-btn cc-btn--primary" type="submit">
        Prepare check-in summary
      </button>
    </form>
  );
}
