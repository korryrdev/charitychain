import { prisma } from '@charitychain/database';

const include = {
  student: true,
  semester: true,
  financialRecord: true,
  history: { orderBy: { createdAt: 'asc' } },
  eligibilityChecks: {
    where: { checked: true },
    include: { criterion: { select: { id: true, title: true, category: true, displayOrder: true } } },
  },
  approvalRounds: {
    orderBy: { sequence: 'desc' },
    take: 1,
    include: {
      decisions: {
        orderBy: { signedAt: 'asc' },
        include: {
          membership: { select: { seat: true } },
        },
      },
    },
  },
};

export function createApplicationsRepository(database = prisma) {
  return {
    findStudentByUserId(userId) {
      return database.student.findUnique({ where: { userId } });
    },
    async listActiveGoodsCatalog() {
      const now = new Date();
      const items = await database.inventoryItem.findMany({
        where: { active: true },
        include: {
          category: { select: { code: true, name: true } },
          batches: {
            where: {
              availableQuantity: { gt: 0 },
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            select: { availableQuantity: true },
          },
        },
        orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }],
      });
      return items
        .map((item) => ({
          id: item.id,
          code: item.sku,
          name: item.name,
          unit: item.unit,
          category: { code: item.category.code, name: item.category.name },
          availableQuantity: item.batches.reduce((sum, batch) => sum + Number(batch.availableQuantity ?? 0), 0),
        }))
        .filter((item) => item.availableQuantity > 0);
    },
    findCatalogItemsByIds(ids) {
      if (!ids?.length) return Promise.resolve([]);
      const now = new Date();
      return database.inventoryItem.findMany({
        where: { id: { in: ids }, active: true },
        include: {
          category: { select: { code: true, name: true } },
          batches: {
            where: {
              availableQuantity: { gt: 0 },
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            select: { availableQuantity: true },
          },
        },
      });
    },
    findSemester(code) {
      return code
        ? database.academicSemester.findUnique({ where: { code } })
        : database.academicSemester.findFirst({ where: { active: true }, orderBy: { startsAt: 'desc' } });
    },
    findFinancialRecord(studentId, semesterId) {
      return database.studentFinancialRecord.findUnique({
        where: { studentId_semesterId: { studentId, semesterId } },
      });
    },
    findDuplicate(studentId, semesterId, type) {
      return database.assistanceApplication.findUnique({
        where: { studentId_semesterId_type: { studentId, semesterId, type } },
        include,
      });
    },
    async create(data, actorUserId) {
      return database.$transaction(async (transaction) => {
        const application = await transaction.assistanceApplication.create({ data });
        await transaction.assistanceApplicationHistory.create({
          data: {
            applicationId: application.id,
            fromStatus: null,
            toStatus: 'DRAFT',
            actorUserId,
            reason: 'APPLICATION_CREATED',
            version: 1,
          },
        });
        return transaction.assistanceApplication.findUniqueOrThrow({ where: { id: application.id }, include });
      });
    },
    findById(id) {
      return database.assistanceApplication.findUnique({ where: { id }, include });
    },
    async list(where, { page, pageSize }) {
      const [items, total] = await database.$transaction([
        database.assistanceApplication.findMany({
          where,
          include,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        database.assistanceApplication.count({ where }),
      ]);
      return { items, total, page, pageSize };
    },
    async updateDraft(id, version, data, actorUserId) {
      return database.$transaction(async (transaction) => {
        const nextVersion = version + 1;
        const result = await transaction.assistanceApplication.updateMany({
          where: { id, status: 'DRAFT', version },
          data: { ...data, financialSnapshotAt: new Date(), version: nextVersion },
        });
        if (!result.count) return null;
        await transaction.assistanceApplicationHistory.create({
          data: {
            applicationId: id,
            fromStatus: 'DRAFT',
            toStatus: 'DRAFT',
            actorUserId,
            reason: 'DRAFT_UPDATED',
            version: nextVersion,
          },
        });
        return transaction.assistanceApplication.findUniqueOrThrow({ where: { id }, include });
      });
    },
    async transition(application, toStatus, actorUserId, reason, extra = {}) {
      return database.$transaction(async (transaction) => {
        const nextVersion = application.version + 1;
        const result = await transaction.assistanceApplication.updateMany({
          where: { id: application.id, status: application.status, version: application.version },
          data: { status: toStatus, version: nextVersion, ...extra },
        });
        if (!result.count) return null;
        await transaction.assistanceApplicationHistory.create({
          data: {
            applicationId: application.id,
            fromStatus: application.status,
            toStatus,
            actorUserId,
            reason,
            version: nextVersion,
          },
        });
        return transaction.assistanceApplication.findUniqueOrThrow({ where: { id: application.id }, include });
      });
    },
  };
}

export const applicationsRepository = createApplicationsRepository();
