import { describe, expect, it } from 'vitest';
import { DEFAULT_GOODS_CATALOG, catalogSku, seedGoodsCatalog } from '../seeds/goodsCatalog.seed.js';

function createFakePrisma({ preExistingItems = [] } = {}) {
  const locations = [];
  const categories = [];
  const items = [...preExistingItems];

  return {
    locations,
    categories,
    items,
    inventoryLocation: {
      count: async () => locations.filter((l) => l.active).length,
      upsert: async ({ where, update, create }) => {
        const existing = locations.find((l) => l.code === where.code);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row = { id: `loc-${locations.length + 1}`, active: true, ...create };
        locations.push(row);
        return row;
      }
    },
    inventoryCategory: {
      upsert: async ({ where, update, create }) => {
        const existing = categories.find((c) => c.code === where.code);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row = { id: `cat-${categories.length + 1}`, active: true, ...create };
        categories.push(row);
        return row;
      }
    },
    inventoryItem: {
      findFirst: async ({ where }) => {
        const clauses = where.OR ?? [];
        return (
          items.find((item) =>
            clauses.some((clause) => {
              if (clause.sku && item.sku === clause.sku) return true;
              if (
                clause.categoryId &&
                item.categoryId === clause.categoryId &&
                item.normalizedName === clause.normalizedName &&
                item.unit === clause.unit
              ) {
                return true;
              }
              return false;
            })
          ) ?? null
        );
      },
      create: async ({ data }) => {
        const row = { id: `item-${items.length + 1}`, active: true, ...data };
        items.push(row);
        return row;
      }
    }
  };
}

describe('goodsCatalog seed', () => {
  it('seeds the Main store location, all 4 categories, and all 23 accepted items idempotently', async () => {
    const db = createFakePrisma();
    await seedGoodsCatalog(db);

    const expectedTotalItems = DEFAULT_GOODS_CATALOG.reduce(
      (sum, cat) => sum + cat.items.length,
      0
    );
    expect(db.locations).toHaveLength(1);
    expect(db.locations[0]).toMatchObject({ code: 'MAIN', name: 'Main store', active: true });
    expect(db.categories.map((c) => c.code)).toEqual([
      'HYGIENE',
      'FOOD_DRINK',
      'PROTECTIVE_WEAR',
      'STATIONERY'
    ]);
    expect(db.items).toHaveLength(expectedTotalItems);

    // Re-running is completely additive and creates zero duplicates.
    await seedGoodsCatalog(db);
    expect(db.categories).toHaveLength(4);
    expect(db.items).toHaveLength(expectedTotalItems);
  });

  it('preserves admin-created items matching category, normalizedName, and unit without SKU collisions', async () => {
    const db = createFakePrisma({
      preExistingItems: [
        {
          id: 'admin-item-1',
          categoryId: 'cat-1',
          sku: 'ITEM-SANITARY-PADS',
          name: 'Sanitary pads',
          normalizedName: 'sanitary pads',
          unit: 'pack',
          active: false
        }
      ]
    });

    await seedGoodsCatalog(db);

    const sanitaryPads = db.items.filter((i) => i.normalizedName === 'sanitary pads');
    expect(sanitaryPads).toHaveLength(1);
    expect(sanitaryPads[0]).toMatchObject({
      id: 'admin-item-1',
      sku: 'ITEM-SANITARY-PADS',
      active: false
    });
    expect(db.items.some((i) => i.sku === catalogSku('Sanitary pads'))).toBe(false);
  });
});
