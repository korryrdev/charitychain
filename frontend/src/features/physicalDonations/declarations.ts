export interface DeclaredLine {
  lineType: 'GOODS' | 'CASH';
  itemId?: string;
  itemName: string;
  quantity: number;
  unit: string;
  declaredValue?: number | string | null;
}

export interface PhysicalDeclaration {
  id: string;
  referenceCode: string;
  donorName: string;
  /** Always masked (*******1234): the server never sends the full number to the clerk. */
  donorPhone: string;
  kind: 'GOODS' | 'CASH' | 'MIXED';
  status: string;
  lines: DeclaredLine[];
  physicalDonationId?: string | null;
  rejectionReason?: string | null;
  rejectedAt?: string | null;
  rejectedBy?: { id: string; name?: string | null; email?: string | null } | null;
  expiresAt: string;
  verifiedAt?: string | null;
  createdAt: string;
}

export interface RejectDeclarationResponse {
  declaration: PhysicalDeclaration;
  replacementContext: {
    declarationId: string;
    referenceCode: string;
    donorName: string;
    donorPhone: string;
  };
}

export type Variance =
  | { kind: 'match' }
  | { kind: 'fewer'; by: number }
  | { kind: 'more'; by: number }
  | { kind: 'undeclared' };

/**
 * Compares what the clerk counted with what the donor declared. `declared` is null for a line the
 * donor never mentioned. A blank or invalid count yields null: nothing to compare yet.
 */
export function compareReceived(declared: number | null, received: number): Variance | null {
  if (!Number.isFinite(received) || received <= 0) return null;
  if (declared === null) return { kind: 'undeclared' };
  if (received === declared) return { kind: 'match' };
  return received < declared ? { kind: 'fewer', by: declared - received } : { kind: 'more', by: received - declared };
}

export function summarizeDeclaredLines(lines: DeclaredLine[]): string {
  const goods = lines.filter((line) => line.lineType === 'GOODS');
  const cash = lines.filter((line) => line.lineType === 'CASH');
  const parts: string[] = [];
  if (goods.length) parts.push(`${goods.length} item${goods.length === 1 ? '' : 's'}`);
  if (cash.length) parts.push('cash');
  return parts.join(' + ');
}
