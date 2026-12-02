import { prisma } from '@charitychain/database';

export function createPhysicalDeclarationsRepository(database = prisma) {
  return {
    create(data) {
      return database.physicalDonationDeclaration.create({ data });
    },
    findCatalogItems(ids) {
      return database.inventoryItem.findMany({
        where: { id: { in: ids }, active: true, category: { active: true } },
        select: { id: true, name: true, unit: true }
      });
    },
    countOpenForDonor(donorUserId, now) {
      return database.physicalDonationDeclaration.count({
        where: { donorUserId, status: 'OPEN', expiresAt: { gt: now } }
      });
    },
    findById(id) {
      return database.physicalDonationDeclaration.findUnique({ where: { id } });
    },
    async list({ search, page, pageSize, now }) {
      const where = {
        status: 'OPEN',
        expiresAt: { gt: now },
        ...(search
          ? {
              OR: [
                { donorName: { contains: search, mode: 'insensitive' } },
                { referenceCode: { contains: search.toUpperCase() } }
              ]
            }
          : {})
      };
      const [items, total] = await database.$transaction([
        database.physicalDonationDeclaration.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize
        }),
        database.physicalDonationDeclaration.count({ where })
      ]);
      return { items, total, page, pageSize };
    }
  };
}

export const physicalDeclarationsRepository = createPhysicalDeclarationsRepository();
