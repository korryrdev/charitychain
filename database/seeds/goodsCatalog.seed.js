// Ensures at least one active storage location exists for physical goods intake.
//
// Goods categories and accepted donation items are NEVER hardcoded or seeded here:
// administrators define the exact accepted goods catalog on /admin/inventory, and
// donors/clerks only see active items configured by an administrator.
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
}
