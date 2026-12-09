const allowedKinds = new Set(['GOODS', 'CASH', 'MIXED']);

const clean = (value: unknown): string => String(value ?? '').trim();

const normalizeKenyanPhone = (value: unknown): string => {
  const digits = clean(value).replace(/[\s+-]/g, '');
  if (/^0[17]\d{8}$/.test(digits)) {
    return `254${digits.slice(1)}`;
  }
  return digits;
};

export interface PhysicalDonationLineDraft {
  id: string;
  type: string;
  name: string;
  /** Catalog item chosen for a goods line; empty for cash lines or before a pick. */
  itemId: string;
  quantity: string | number;
  unit: string;
  declaredValue: string | number;
}

export interface PhysicalDonationValidationErrors {
  donorName?: string;
  donorPhone?: string;
  kind?: string;
  lines?: string;
  lineErrors?: Array<Record<string, string>>;
}

export function createDonationLine(type: string = 'GOODS'): PhysicalDonationLineDraft {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
    type,
    name: '',
    itemId: '',
    quantity: '1',
    unit: 'item',
    declaredValue: ''
  };
}

export function validatePhysicalDonationDeclaration(
  values: Record<string, any>,
): PhysicalDonationValidationErrors {
  const errors: PhysicalDonationValidationErrors = {};
  const donorName = clean(values.donorName);
  const donorPhone = normalizeKenyanPhone(values.donorPhone);
  const kind = clean(values.kind).toUpperCase();
  const lines: Array<Record<string, any>> = Array.isArray(values.lines) ? values.lines : [];

  if (donorName.length < 2) errors.donorName = 'Enter the donor name.';
  if (!/^254[17]\d{8}$/.test(donorPhone)) errors.donorPhone = 'Use 2547XXXXXXXX or 2541XXXXXXXX.';
  if (!allowedKinds.has(kind)) errors.kind = 'Choose what you are bringing.';
  if (!lines.length) errors.lines = 'Add at least one item or cash amount.';

  const lineErrors = lines.map((line) => {
    const error: Record<string, string> = {};
    const type = clean(line.type).toUpperCase();
    const quantity = Number(line.quantity);
    if (!['GOODS', 'CASH'].includes(type)) error.type = 'Choose a line type.';
    if (type === 'GOODS' && clean(line.name).length < 2) error.name = 'Select an accepted item.';
    if (!Number.isFinite(quantity) || quantity <= 0) error.quantity = 'Enter a quantity above zero.';
    if (type === 'GOODS' && !clean(line.unit)) error.unit = 'Enter a unit.';
    if (type === 'CASH' && (!Number.isFinite(Number(line.declaredValue)) || Number(line.declaredValue) <= 0)) {
      error.declaredValue = 'Enter the cash amount in KES.';
    }
    return error;
  });

  if (lineErrors.some((line) => Object.keys(line).length)) errors.lineErrors = lineErrors;
  return errors;
}

export function normalisePhysicalDonation(values: Record<string, any>) {
  const lines: Array<Record<string, any>> = Array.isArray(values.lines) ? values.lines : [];
  return {
    donorName: clean(values.donorName),
    donorPhone: normalizeKenyanPhone(values.donorPhone),
    kind: clean(values.kind).toUpperCase(),
    lines: lines.map((line) => ({
      type: clean(line.type).toUpperCase(),
      itemId: clean(line.itemId) || undefined,
      name: clean(line.name) || 'Cash donation',
      quantity: Number(line.quantity),
      unit: clean(line.unit) || 'KES',
      declaredValue: line.declaredValue === '' ? undefined : Number(line.declaredValue)
    }))
  };
}
