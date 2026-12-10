import { prisma } from '@charitychain/database';

const include = {
  rejectedBy: { select: { id: true, name: true, email: true } }
};

export function createPhysicalDeclarationsRepository(database = prisma) {
  return {
    create(data) {
      return database.physicalDonationDeclaration.create({ data, include });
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
      return database.physicalDonationDeclaration.findUnique({ where: { id }, include });
    },
    async list({ search, status = 'OPEN', page = 1, pageSize = 20, now }) {
      const statusClause =
        status === 'ALL'
          ? {}
          : status === 'OPEN'
            ? { status: 'OPEN', expiresAt: { gt: now } }
            : { status };

      const where = {
        ...statusClause,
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
          include,
          orderBy: status === 'REJECTED' ? [{ rejectedAt: 'desc' }, { createdAt: 'desc' }] : [{ createdAt: 'desc' }],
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
