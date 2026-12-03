// Starter list of goods donors can pick when declaring a donation.
//
// Donors see these as one plain alphabetical list. The categories below exist only because
// inventory needs them for reporting and stock-taking; they are never shown to donors.
//
// The seed is additive and idempotent: existing rows are left untouched (empty `update`), so an
// administrator who renames, re-unit or deactivates an item is not overridden by the next seed run.
const catalog = [
  { code: 'HYGIENE', name: 'Hygiene & toiletries', items: [
    ['Colgate toothpaste', 'tube'],
    ['Toothbrush', 'piece'],
    ['Bar soap', 'bar'],
    ['Tissues', 'box'],
    ['Toilet paper', 'roll'],
    ['Sanitary pads', 'pack'],
    ['Hand sanitizer', 'bottle'],
    ['Body lotion', 'bottle'],
    ['Face masks', 'box']
  ] },
  { code: 'FOOD_DRINK', name: 'Food & drinks', items: [
    ['Bottled water', 'bottle'],
    ['Juice drinks', 'carton'],
    ['Maize flour', 'packet'],
    ['Rice', 'kg'],
    ['Cooking oil', 'bottle'],
    ['Sugar', 'kg']
  ] },
  { code: 'PROTECTIVE_WEAR', name: 'Protective wear & uniforms', items: [
    ['Disposable gloves', 'box'],
    ['Lab coat', 'piece'],
    ['Engineering boots', 'pair'],
    ['Overalls', 'piece'],
    ['Safety helmet', 'piece']
  ] },
  { code: 'STATIONERY', name: 'Stationery', items: [
    ['Exercise books', 'book'],
    ['Pens', 'box'],
    ['Calculator', 'piece']
  ] }
];

const sku = (name) => `CATALOG-${name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

export async function seedGoodsCatalog(prisma) {
  // Accepted goods need somewhere to be stored; start with one main store administrators can extend.
  await prisma.inventoryLocation.upsert({
    where: { code: 'MAIN' },
    update: {},
    create: { code: 'MAIN', name: 'Main store' }
  });
  for (const category of catalog) {
    const record = await prisma.inventoryCategory.upsert({
      where: { code: category.code },
      update: {},
      create: { code: category.code, name: category.name }
    });
    for (const [name, unit] of category.items) {
      await prisma.inventoryItem.upsert({
        where: { sku: sku(name) },
        update: {},
        create: {
          categoryId: record.id,
          sku: sku(name),
          name,
          normalizedName: name.trim().toLowerCase(),
          unit
        }
      });
    }
  }
}
