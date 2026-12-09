import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { AppError } from '../../errors/AppError.js';
import { ConflictError } from '../../errors/ConflictError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { assertApplicationTransition } from './applicationStateMachine.js';
import { toApplication } from './applications.mapper.js';
import { assertCanCreate, assertCanRead, assertCanReview, assertOwns } from './applications.policy.js';
import { applicationsRepository } from './applications.repository.js';
import { assertNoDuplicateApplication } from './duplicatePrevention.service.js';

const MAX_UPKEEP_AMOUNT = new Prisma.Decimal(15000);
const MAX_UNVERIFIED_TUITION_AMOUNT = new Prisma.Decimal(150000);

function missing(message = 'Application not found.') {
  return new AppError({ message, code: ERROR_CODES.APPLICATION_NOT_FOUND, statusCode: 404 });
}

function validateAmount(type, amount, record) {
  if (type === 'GOODS') {
    return new Prisma.Decimal(0);
  }
  const requested = new Prisma.Decimal(amount ?? 0);
  if (requested.lessThanOrEqualTo(0)) {
    throw new ConflictError('Requested amount must be greater than zero.');
  }
  if (type === 'UPKEEP' && requested.greaterThan(MAX_UPKEEP_AMOUNT)) {
    throw new ConflictError(`Upkeep assistance cannot exceed KES ${MAX_UPKEEP_AMOUNT}.`);
  }
  if (type === 'TUITION') {
    if (record) {
      if (record.outstandingBalance.lessThanOrEqualTo(0) || requested.greaterThan(record.outstandingBalance)) {
        throw new ConflictError('Tuition assistance cannot exceed the current outstanding fee balance.');
      }
    } else if (requested.greaterThan(MAX_UNVERIFIED_TUITION_AMOUNT)) {
      throw new ConflictError(
        `Tuition assistance without a synced fee statement cannot exceed KES ${MAX_UNVERIFIED_TUITION_AMOUNT}.`
      );
    }
  }
  return requested;
}

async function resolveRequestedItems(repository, rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new AppError({
      message: 'Select at least one physical item and quantity.',
      code: ERROR_CODES.VALIDATION_FAILED,
      statusCode: 422,
    });
  }
  const deduped = new Map();
  for (const entry of rawItems) {
    const qty = Number(entry.quantity ?? 0);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      throw new AppError({
        message: 'Each physical item quantity must be between 1 and 20.',
        code: ERROR_CODES.VALIDATION_FAILED,
        statusCode: 422,
      });
    }
    deduped.set(entry.itemId, (deduped.get(entry.itemId) ?? 0) + qty);
  }
  const ids = [...deduped.keys()];
  const catalogRows = await repository.findCatalogItemsByIds(ids);
  if (catalogRows.length !== ids.length) {
    throw new AppError({
      message: 'One or more selected physical goods items are unavailable in the configured catalog.',
      code: ERROR_CODES.VALIDATION_FAILED,
      statusCode: 422,
    });
  }
  const byId = new Map(catalogRows.map((row) => [row.id, row]));
  return ids.map((id) => {
    const item = byId.get(id);
    const availableQuantity = (item.batches ?? []).reduce(
      (sum, batch) => sum + Number(batch.availableQuantity ?? 0),
      0
    );
    const requestedQty = Math.min(20, deduped.get(id));
    if (availableQuantity <= 0) {
      throw new AppError({
        message: `${item.name} is not currently available in the store.`,
        code: ERROR_CODES.VALIDATION_FAILED,
        statusCode: 422,
      });
    }
    if (requestedQty > availableQuantity) {
      throw new AppError({
        message: `Only ${availableQuantity} ${item.unit} of ${item.name} currently available in store.`,
        code: ERROR_CODES.VALIDATION_FAILED,
        statusCode: 422,
      });
    }
    return {
      itemId: item.id,
      itemCode: item.sku,
      itemName: item.name,
      unit: item.unit,
      categoryCode: item.category.code,
      categoryName: item.category.name,
      quantity: requestedQty,
    };
  });
}

function reference() {
  return `APP-${new Date().getUTCFullYear()}-${randomBytes(6).toString('hex').toUpperCase()}`;
}

export function createApplicationsService(repository = applicationsRepository) {
  return {
    async goodsCatalog(auth) {
      assertCanCreate(auth);
      return repository.listActiveGoodsCatalog();
    },
    async create(auth, input) {
      assertCanCreate(auth);
      const student = await repository.findStudentByUserId(auth.user.id);
      if (!student || student.academicStatus !== 'ACTIVE') {
        throw missing('An active linked student record is required.');
      }
      const semester = await repository.findSemester(input.semesterCode);
      if (!semester?.active) throw new ConflictError('Applications are accepted only for the active semester.');
      const financial = await repository.findFinancialRecord(student.id, semester.id);
      assertNoDuplicateApplication(await repository.findDuplicate(student.id, semester.id, input.type));
      const amount = validateAmount(input.type, input.requestedAmount, financial);
      const requestedItems =
        input.type === 'GOODS' ? await resolveRequestedItems(repository, input.requestedItems) : null;
      try {
        return toApplication(
          await repository.create(
            {
              reference: reference(),
              studentId: student.id,
              semesterId: semester.id,
              type: input.type,
              requestedAmount: amount,
              ...(requestedItems ? { requestedItems } : {}),
              reason: input.reason,
              financialRecordId: financial?.id ?? null,
              outstandingBalanceSnapshot: financial?.outstandingBalance ?? new Prisma.Decimal(0),
            },
            auth.user.id
          )
        );
      } catch (error) {
        if (error.code === 'P2002') {
          throw new ConflictError('A student may submit only one application of each type per semester.', {
            code: ERROR_CODES.APPLICATION_DUPLICATE,
          });
        }
        throw error;
      }
    },
    async updateDraft(auth, id, input) {
      const application = await repository.findById(id);
      if (!application) throw missing();
      assertOwns(auth, application);
      const financial = await repository.findFinancialRecord(application.studentId, application.semesterId);
      const requestedAmount = validateAmount(application.type, input.requestedAmount, financial);
      const requestedItems =
        application.type === 'GOODS' && input.requestedItems
          ? await resolveRequestedItems(repository, input.requestedItems)
          : undefined;
      const updated = await repository.updateDraft(
        id,
        input.version,
        {
          requestedAmount,
          ...(requestedItems ? { requestedItems } : {}),
          reason: input.reason,
          financialRecordId: financial?.id ?? null,
          outstandingBalanceSnapshot: financial?.outstandingBalance ?? new Prisma.Decimal(0),
        },
        auth.user.id
      );
      if (!updated) throw new ConflictError('The draft changed concurrently or is no longer editable.');
      return toApplication(updated);
    },
    async submit(auth, id) {
      const application = await repository.findById(id);
      if (!application) throw missing();
      assertOwns(auth, application);
      assertApplicationTransition(application.status, 'SUBMITTED');
      const semester = await repository.findSemester(application.semester.code);
      if (!semester?.active) throw new ConflictError('The application semester is no longer active.');
      const financial = await repository.findFinancialRecord(application.studentId, application.semesterId);
      validateAmount(application.type, application.requestedAmount, financial);
      if (application.type === 'GOODS') {
        if (!Array.isArray(application.requestedItems) || !application.requestedItems.length) {
          throw new ConflictError('Select at least one physical item before submitting.');
        }
        await resolveRequestedItems(
          repository,
          application.requestedItems.map((entry) => ({
            itemId: entry.itemId,
            quantity: entry.quantity,
          }))
        );
      }
      const updated = await repository.transition(application, 'SUBMITTED', auth.user.id, 'STUDENT_SUBMITTED', {
        submittedAt: new Date(),
        financialRecordId: financial?.id ?? null,
        outstandingBalanceSnapshot: financial?.outstandingBalance ?? new Prisma.Decimal(0),
        financialSnapshotAt: new Date(),
      });
      if (!updated) throw new ConflictError('The application changed concurrently.');
      return toApplication(updated);
    },
    async cancel(auth, id) {
      const application = await repository.findById(id);
      if (!application) throw missing();
      assertOwns(auth, application);
      assertApplicationTransition(application.status, 'CANCELLED');
      const updated = await repository.transition(application, 'CANCELLED', auth.user.id, 'STUDENT_CANCELLED', {
        cancelledAt: new Date(),
        completedAt: new Date(),
      });
      if (!updated) throw new ConflictError('The application changed concurrently.');
      return toApplication(updated);
    },
    async get(auth, id) {
      const application = await repository.findById(id);
      if (!application) throw missing();
      assertCanRead(auth, application);
      return toApplication(application);
    },
    async listMine(auth, query) {
      assertCanCreate(auth);
      const student = await repository.findStudentByUserId(auth.user.id);
      if (!student) throw missing('Linked student record not found.');
      const result = await repository.list(
        {
          studentId: student.id,
          ...(query.status ? { status: query.status } : {}),
          ...(query.type ? { type: query.type } : {}),
        },
        query
      );
      return { ...result, items: result.items.map(toApplication) };
    },
    async listAll(auth, query) {
      assertCanReview(auth);
      const result = await repository.list(
        {
          ...(query.status ? { status: query.status } : {}),
          ...(query.type ? { type: query.type } : {}),
        },
        query
      );
      return { ...result, items: result.items.map(toApplication) };
    },
    async transition(auth, id, input) {
      assertCanReview(auth);
      const application = await repository.findById(id);
      if (!application) throw missing();
      if (application.version !== input.version) throw new ConflictError('The application changed concurrently.');
      assertApplicationTransition(application.status, input.status);
      const terminal = ['REJECTED', 'DECLINED', 'FUNDED'].includes(input.status);
      const updated = await repository.transition(
        application,
        input.status,
        auth.user.id,
        input.reason,
        terminal ? { completedAt: new Date() } : {}
      );
      if (!updated) throw new ConflictError('The application changed concurrently.');
      return toApplication(updated);
    },
  };
}

export const applicationsService = createApplicationsService();
