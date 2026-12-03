import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { usePermissions } from '../../features/authorization/hooks/usePermissions';
import { inventoryApi } from '../../features/inventory/services/inventory.api';
import { getErrorMessage } from '../../services/errorMapper';

interface PhysicalDonationLine {
  id: string;
  lineType: string;
  itemName: string;
  quantity: number;
  unit: string;
  declaredValue?: string | number | null;
  acceptedQuantity?: number | null;
  inspectionStatus?: string | null;
}

interface PhysicalDonationDetail {
  id: string;
  kind?: string;
  status: string;
  recordedByMe?: boolean;
  lines: PhysicalDonationLine[];
}

interface StorageLocation {
  id: string;
  name: string;
  active: boolean;
}

const STOCKABLE = ['ACCEPTED', 'DEPOSIT_PENDING', 'DEPOSIT_MATCHED'];

/** Step 2: book inspector-accepted goods into stock against the approved catalog. */
function AddToStock({ donation }: { donation: PhysicalDonationDetail }) {
  const { hasPermission } = usePermissions();
  const accepted = donation.lines.filter(
    (line) =>
      line.lineType === 'GOODS' &&
      (line.acceptedQuantity ?? 0) > 0 &&
      ['ACCEPTED', 'PARTIALLY_ACCEPTED'].includes(line.inspectionStatus ?? '')
  );
  const [locations, setLocations] = useState<StorageLocation[] | null>(null);
  const [locationId, setLocationId] = useState('');
  const [batchNumbers, setBatchNumbers] = useState<Record<string, string>>(() =>
    Object.fromEntries(accepted.map((line, index) => [line.id, `B-${donation.id.slice(0, 8).toUpperCase()}-${index + 1}`]))
  );
  const [expiries, setExpiries] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [received, setReceived] = useState(false);
  const [pending, setPending] = useState(false);
  const canManage = hasPermission('inventory:manage');

  useEffect(() => {
    if (!canManage) return;
    inventoryApi
      .locations()
      .then(({ locations: all }) => {
        const active = (all ?? []).filter((entry) => entry.active);
        setLocations(active);
        setLocationId((current) => current || active[0]?.id || '');
      })
      .catch((cause: unknown) => {
        setLocations([]);
        setFailed(true);
        setMessage(getErrorMessage(cause, 'Failed to load storage locations.'));
      });
  }, [canManage]);

  if (!accepted.length) return null;

  if (!canManage) {
    return (
      <p className="muted">
        This inspection is complete. An inventory manager needs to add the accepted goods to stock.
      </p>
    );
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    try {
      const { batches } = (await inventoryApi.receiveDonation(donation.id, {
        locationId,
        lines: accepted.map((line) => ({
          lineId: line.id,
          batchNumber: batchNumbers[line.id],
          ...(expiries[line.id] ? { expiresAt: `${expiries[line.id]}T23:59:59+03:00` } : {}),
        })),
      })) as { batches?: unknown[] };
      setFailed(false);
      setReceived(true);
      setMessage(`${batches?.length ?? accepted.length} batch(es) added to stock.`);
    } catch (cause: unknown) {
      setFailed(true);
      setMessage(getErrorMessage(cause, 'Failed to add goods to stock.'));
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="portal-card">
      <h2>Add accepted goods to stock</h2>
      {message && (
        <p className="clerk-message" role={failed ? 'alert' : 'status'}>
          {message} {received && <Link to="/clerk/inventory">View inventory</Link>}
        </p>
      )}
      {locations !== null && locations.length === 0 ? (
        <p className="muted">No storage location exists yet. Ask an administrator to create one.</p>
      ) : (
        <form className="inspection-form" onSubmit={submit}>
          <label>
            Storage location
            <select value={locationId} onChange={(event) => setLocationId(event.target.value)} required>
              {(locations ?? []).map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </select>
          </label>
          {accepted.map((line) => (
            <div key={line.id} className="inspection-line">
              <label>
                Batch number for {line.itemName} ({line.acceptedQuantity} {line.unit})
                <input
                  value={batchNumbers[line.id] ?? ''}
                  onChange={(event) => setBatchNumbers({ ...batchNumbers, [line.id]: event.target.value })}
                  minLength={4}
                  required
                />
              </label>
              <label>
                Expiry date (optional)
                <input
                  type="date"
                  value={expiries[line.id] ?? ''}
                  onChange={(event) => setExpiries({ ...expiries, [line.id]: event.target.value })}
                />
              </label>
            </div>
          ))}
          <button className="primary-button" disabled={pending || !locationId}>
            {pending ? 'Adding…' : 'Add to stock'}
          </button>
        </form>
      )}
    </section>
  );
}

export function InspectGoodsPage() {
  const { donationId } = useParams<{ donationId: string }>();
  const [donation, setDonation] = useState<PhysicalDonationDetail | null>(null);
  const [decision, setDecision] = useState('ACCEPTED');
  const [quantities, setQuantities] = useState<Record<string, number | string>>({});
  const [unitValues, setUnitValues] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!donationId) return;
    inventoryApi
      .physicalDonation(donationId)
      .then(({ donation: value }) => {
        const typedDonation = value as PhysicalDonationDetail;
        setDonation(typedDonation);
        const goodsLines = typedDonation.lines.filter((line) => line.lineType === 'GOODS');
        setQuantities(Object.fromEntries(goodsLines.map((line) => [line.id, line.quantity])));
        setUnitValues(
          Object.fromEntries(
            goodsLines.map((line) => [line.id, line.declaredValue ? String(line.declaredValue) : ''])
          )
        );
      })
      .catch((cause: unknown) =>
        setMessage(getErrorMessage(cause, 'Failed to load physical donation.'))
      );
  }, [donationId]);

  const goodsLines = donation?.lines.filter((line) => line.lineType === 'GOODS') ?? [];

  const inspect = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!donationId || !donation || !goodsLines.length) return;
    try {
      const { donation: updated } = await inventoryApi.inspect(donationId, {
        decision,
        notes,
        lines: goodsLines.map((line) => {
          const acceptedQuantity = Number(quantities[line.id] ?? 0);
          const approvedUnitValue = Number(unitValues[line.id] ?? 0);
          return {
            lineId: line.id,
            acceptedQuantity,
            ...(acceptedQuantity > 0 ? { approvedUnitValue } : {}),
            ...(decision !== 'ACCEPTED' ? { rejectionReason: notes || 'Inspection adjustment' } : {}),
          };
        }),
      });
      // Keep the freshly inspected lines and status so the stock step can follow immediately.
      setDonation({ ...(updated as PhysicalDonationDetail), recordedByMe: donation.recordedByMe });
      setMessage(`Inspection recorded: ${(updated as PhysicalDonationDetail).status.replaceAll('_', ' ')}.`);
    } catch (cause: unknown) {
      setMessage(getErrorMessage(cause, 'Failed to record inspection.'));
    }
  };

  if (!donation) {
    return (
      <main className="portal-page">
        <p className="loading-state">Loading donation…</p>
        {message && <p className="form-error">{message}</p>}
      </main>
    );
  }

  const awaitingInspection = donation.status === 'CONFIRMED';

  return (
    <main className="portal-page clerk-page">
      <p className="section-kicker">Goods inspection</p>
      <h1>Inspect confirmed receipt.</h1>
      <p>
        This step evaluates physical condition and count; it cannot change the donor’s confirmation
        record.
      </p>
      {message && <p className="clerk-message">{message}</p>}
      {!goodsLines.length ? (
        <p className="muted">
          This donation contains cash lines only ({donation.status.replaceAll('_', ' ')}) and does
          not require physical goods inspection.
        </p>
      ) : awaitingInspection && donation.recordedByMe ? (
        <p className="clerk-message" role="alert">
          You recorded this receipt, so another clerk must inspect it. This keeps recording and
          inspection independent.
        </p>
      ) : awaitingInspection ? (
        <form className="inspection-form" onSubmit={inspect}>
          <label>
            Decision
            <select value={decision} onChange={(event) => setDecision(event.target.value)}>
              <option value="ACCEPTED">Accept</option>
              <option value="PARTIALLY_ACCEPTED">Partially accept</option>
              <option value="DECLINED">Decline</option>
            </select>
          </label>
          {goodsLines.map((line) => (
            <div key={line.id} className="inspection-line">
              <label>
                {line.itemName} ({line.quantity} {line.unit} declared)
                <input
                  type="number"
                  min={0}
                  max={line.quantity}
                  value={quantities[line.id] ?? 0}
                  onChange={(event) => setQuantities({ ...quantities, [line.id]: event.target.value })}
                />
              </label>
              <label>
                Approved unit value (KES)
                <input
                  type="number"
                  min={0.01}
                  step={0.01}
                  required={Number(quantities[line.id] ?? 0) > 0}
                  value={unitValues[line.id] ?? ''}
                  onChange={(event) => setUnitValues({ ...unitValues, [line.id]: event.target.value })}
                />
              </label>
            </div>
          ))}
          <label>
            Inspection notes
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>
          <button className="primary-button">Record inspection</button>
        </form>
      ) : STOCKABLE.includes(donation.status) ? (
        <AddToStock donation={donation} />
      ) : (
        <p className="muted">
          This receipt is {donation.status.replaceAll('_', ' ').toLowerCase()} and no longer needs
          inspection.
        </p>
      )}
    </main>
  );
}
