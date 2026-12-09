import { createDonationLine, type PhysicalDonationLineDraft } from '../validation/physicalDonation.schema';

export interface GoodsCatalogItem {
  id: string;
  name: string;
  unit: string;
  category?: { name: string } | null;
}

export interface DonationLineEditorProps {
  lines: PhysicalDonationLineDraft[];
  errors?: Array<Record<string, string>>;
  onChange: (lines: PhysicalDonationLineDraft[]) => void;
  catalog?: GoodsCatalogItem[];
  catalogLoading?: boolean;
}

export function DonationLineEditor({ lines, errors = [], onChange, catalog = [], catalogLoading = false }: DonationLineEditorProps) {
  const update = (id: string, field: keyof PhysicalDonationLineDraft, value: string) =>
    onChange(lines.map((line) => (line.id === id ? { ...line, [field]: value } : line)));
  // Changing the line type starts that line afresh, so text typed as a cash description can never
  // survive as a goods item name that was not picked from the catalog.
  const changeType = (id: string, type: string) =>
    onChange(
      lines.map((line) =>
        line.id === id ? { ...line, type, name: '', itemId: '', unit: 'item' } : line
      )
    );
  const remove = (id: string) => onChange(lines.filter((line) => line.id !== id));
  const add = (type: string = 'GOODS') => onChange([...lines, createDonationLine(type)]);
  // One plain alphabetical list: donors pick a product, not a category.
  const sortedCatalog = [...catalog].sort((a, b) => a.name.localeCompare(b.name));
  const selectGoodsItem = (id: string, selectedItemId: string) => {
    const picked = catalog.find((item) => item.id === selectedItemId);
    onChange(
      lines.map((line) =>
        line.id === id
          ? {
              ...line,
              itemId: picked?.id ?? '',
              name: picked?.name ?? '',
              unit: picked?.unit ?? 'item',
            }
          : line
      )
    );
  };

  return (
    <fieldset className="physical-lines">
      <legend>What are you bringing?</legend>
      {!catalogLoading && catalog.length === 0 && lines.some((line) => line.type !== 'CASH') && (
        <p className="muted" role="status">
          No physical goods are currently configured for donation. Check back later or switch to a cash or online M-Pesa donation.
        </p>
      )}
      {lines.map((line, index) => {
        const lineError = errors[index] ?? {};
        const cash = line.type === 'CASH';
        return (
          <section className="physical-line" key={line.id} aria-label={`Donation entry ${index + 1}`}>
            <div className="physical-line__head">
              <strong>Entry {index + 1}</strong>
              {lines.length > 1 && (
                <button type="button" className="text-button" onClick={() => remove(line.id)}>
                  Remove
                </button>
              )}
            </div>
            <label>
              Type
              <select value={line.type} onChange={(event) => changeType(line.id, event.target.value)}>
                <option value="GOODS">Physical good</option>
                <option value="CASH">Cash</option>
              </select>
            </label>
            <label>
              {cash ? 'Description' : 'Item'}
              {cash ? (
                <input
                  value={line.name}
                  placeholder="Cash donation"
                  onChange={(event) => update(line.id, 'name', event.target.value)}
                />
              ) : (
                <select
                  value={catalog.some((item) => item.id === line.itemId) ? line.itemId : ''}
                  onChange={(event) => selectGoodsItem(line.id, event.target.value)}
                  disabled={catalogLoading || catalog.length === 0}
                >
                  <option value="" disabled>
                    {catalogLoading
                      ? 'Loading accepted goods…'
                      : catalog.length === 0
                        ? 'No accepted goods are listed right now'
                        : 'Select an accepted item'}
                  </option>
                  {sortedCatalog.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}
              {lineError.name && <small>{lineError.name}</small>}
            </label>
            <label>
              Quantity
              <input
                type="number"
                min={1}
                value={line.quantity}
                onChange={(event) => update(line.id, 'quantity', event.target.value)}
              />
              {lineError.quantity && <small>{lineError.quantity}</small>}
            </label>
            {!cash && (
              <label>
                Unit
                <input value={line.unit} placeholder="item" readOnly aria-readonly="true" />
                {lineError.unit && <small>{lineError.unit}</small>}
              </label>
            )}
            {cash && (
              <label>
                Amount (KES)
                <input
                  type="number"
                  min={1}
                  value={line.declaredValue}
                  onChange={(event) => update(line.id, 'declaredValue', event.target.value)}
                />
                {lineError.declaredValue && <small>{lineError.declaredValue}</small>}
              </label>
            )}
          </section>
        );
      })}
      <div className="physical-lines__actions">
        <button type="button" className="secondary-button" onClick={() => add('GOODS')}>
          Add an item
        </button>
        <button type="button" className="secondary-button" onClick={() => add('CASH')}>
          Add cash
        </button>
      </div>
    </fieldset>
  );
}
