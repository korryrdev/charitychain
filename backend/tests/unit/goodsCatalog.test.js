import { describe, expect, it } from 'vitest';
import { createInventoryRepository } from '../../src/modules/inventory/inventory.repository.js';
import { createInventoryService } from '../../src/modules/inventory/inventory.service.js';

function fakeDatabase(rows = []) {
  const calls = [];
  return {
    calls,
    inventoryItem: {
      findMany: (args) => {
        calls.push(args);
        return Promise.resolve(rows);
      }
    }
  };
}

describe('donor goods catalog', () => {
  it('queries only active items in active categories', async () => {
    const database = fakeDatabase();
    await createInventoryRepository(database).listActiveItemsForDonors();
    expect(database.calls).toHaveLength(1);
    expect(database.calls[0].where).toEqual({ active: true, category: { active: true } });
  });

  it('selects only donor-safe fields and never stock or staff-only data', async () => {
    const database = fakeDatabase();
    await createInventoryRepository(database).listActiveItemsForDonors();
    const { select } = database.calls[0];
    expect(Object.keys(select).sort()).toEqual(['id', 'name', 'unit']);
    for (const forbidden of ['category', 'sku', 'batches', 'normalizedName', 'availableQuantity']) {
      expect(select).not.toHaveProperty(forbidden);
    }
  });

  it('orders alphabetically by item name for a plain, uncategorised list', async () => {
    const database = fakeDatabase();
    await createInventoryRepository(database).listActiveItemsForDonors();
    expect(database.calls[0].orderBy).toEqual([{ name: 'asc' }]);
  });

  it('is available to any authenticated donor: the service takes no permission check', async () => {
    const rows = [{ id: 'item-1', name: 'Sanitary pads', unit: 'pack' }];
    const service = createInventoryService(createInventoryRepository(fakeDatabase(rows)));
    await expect(service.listGoodsCatalogForDonors()).resolves.toEqual(rows);
  });

  it('lists an item once even when it exists under two SKUs', async () => {
    const rows = [
      { id: 'a', name: 'Bar soap', unit: 'bar' },
      { id: 'b', name: ' bar soap ', unit: 'Bar' },
      { id: 'c', name: 'Bar soap', unit: 'carton' }
    ];
    const service = createInventoryService(createInventoryRepository(fakeDatabase(rows)));
    const items = await service.listGoodsCatalogForDonors();
    expect(items.map((item) => item.id)).toEqual(['a', 'c']);
  });
});
