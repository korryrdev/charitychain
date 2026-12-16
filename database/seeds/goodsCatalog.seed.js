// Additive, idempotent seed for the baseline storage location, goods categories,
// and accepted donation items.
//
// Existing rows are left untouched (`update: {}` and existence checks by SKU or
// category + normalizedName + unit), so any renames, unit changes, or active
// toggles made by an administrator on /admin/inventory are preserved across deploys.
export const DEFAULT_GOODS_CATALOG = Object.freeze([
  {
    code: 'HYGIENE',
    name: 'Hygiene & toiletries',
    description: 'Daily personal care, sanitary, and hygiene essentials.',
    items: [
      ['Colgate toothpaste', 'tube'],
      ['Toothbrush', 'piece'],
      ['Bar soap', 'bar'],
      ['Tissues', 'box'],
      ['Toilet paper', 'roll'],
      ['Sanitary pads', 'pack'],
      ['Hand sanitizer', 'bottle'],
      ['Body lotion', 'bottle'],
      ['Face masks', 'box']
    ]
  },
  {
    code: 'FOOD_DRINK',
    name: 'Food & drinks',
    description: 'Non-perishable dry food staples and packaged beverages.',
    items: [
      ['Bottled water', 'bottle'],
      ['Juice drinks', 'carton'],
      ['Maize flour', 'packet'],
      ['Rice', 'kg'],
      ['Cooking oil', 'bottle'],
      ['Sugar', 'kg']
    ]
  },
  {
    code: 'PROTECTIVE_WEAR',
    name: 'Protective wear & uniforms',
    description: 'Lab, workshop, and personal protective equipment.',
    items: [
      ['Disposable gloves', 'box'],
      ['Lab coat', 'piece'],
      ['Engineering boots', 'pair'],
      ['Overalls', 'piece'],
      ['Safety helmet', 'piece']
    ]
  },
  {
    code: 'STATIONERY',
    name: 'Stationery',
    description: 'Academic writing, calculation, and study supplies.',
    items: [
      ['Exercise books', 'book'],
      ['Pens', 'box'],
      ['Calculator', 'piece']
    ]
  }
]);

export function catalogSku(name) {
  return `CATALOG-${name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}`;
}

export async function seedGoodsCatalog(prisma) {
  const activeLocationCount = await prisma.inventoryLocation.count({
    where: { active: true }
  });
  if (activeLocationCount === 0) {
    await prisma.inventoryLocation.upsert({
      where: { code: 'MAIN' },
      update: { active: true },
      create: { code: 'MAIN', name: 'Main store' }
    });
  }

  for (const category of DEFAULT_GOODS_CATALOG) {
    const record = await prisma.inventoryCategory.upsert({
      where: { code: category.code },
      update: {},
      create: {
        code: category.code,
        name: category.name,
        description: category.description
      }
    });

    for (const [name, unit] of category.items) {
      const normalizedName = name.trim().toLowerCase();
      const sku = catalogSku(name);
      const existing = await prisma.inventoryItem.findFirst({
        where: {
          OR: [{ sku }, { categoryId: record.id, normalizedName, unit }]
        }
      });
      if (existing) continue;

      await prisma.inventoryItem.create({
        data: {
          categoryId: record.id,
          sku,
          name,
          normalizedName,
          unit
        }
      });
    }
  }
}
