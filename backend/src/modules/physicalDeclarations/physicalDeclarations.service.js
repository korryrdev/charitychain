import { randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@charitychain/database';
import { AppError } from '../../errors/AppError.js';
import { ConflictError } from '../../errors/ConflictError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { blindIndex, decryptString, encryptString } from '../../security/encryption.js';
import { auditLogsService } from '../auditLogs/auditLogs.service.js';
import { createPhysicalDonationsRepository } from '../physicalDonations/physicalDonations.repository.js';
import { assertRecordAccess } from '../physicalDonations/physicalDonations.policy.js';
import { createPhysicalDonationsService } from '../physicalDonations/physicalDonations.service.js';
import { toDeclaration } from './physicalDeclarations.mapper.js';
import { physicalDeclarationsRepository } from './physicalDeclarations.repository.js';

export const DECLARATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_OPEN_DECLARATIONS_PER_DONOR = 5;

// No 0/O/1/I/L so a code read aloud or copied by hand at the desk is not misheard.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newReferenceCode() {
  return `DEC-${Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')}`;
}

const notFound = () =>
  new AppError({ message: 'Declaration not found.', code: ERROR_CODES.RESOURCE_NOT_FOUND, statusCode: 404 });
const isOpen = (declaration, now) => declaration.status === 'OPEN' && declaration.expiresAt > now;

export function createPhysicalDeclarationsService({
  repository = physicalDeclarationsRepository,
  database = prisma,
  audit = auditLogsService,
  clock = () => new Date()
} = {}) {
  return {
    async create(auth, input) {
      const now = clock();
      if ((await repository.countOpenForDonor(auth.user.id, now)) >= MAX_OPEN_DECLARATIONS_PER_DONOR) {
        throw new ConflictError(
          `You already have ${MAX_OPEN_DECLARATIONS_PER_DONOR} open declarations. Hand those over, or wait for them to expire, before adding another.`
        );
      }

      const goodsIds = [...new Set(input.lines.filter((line) => line.lineType === 'GOODS').map((line) => line.itemId))];
      const catalog = goodsIds.length ? await repository.findCatalogItems(goodsIds) : [];
      const catalogById = new Map(catalog.map((item) => [item.id, item]));
      if (goodsIds.some((id) => !catalogById.has(id))) {
        throw new AppError({
          message: 'One or more items are not in the accepted goods list.',
          code: ERROR_CODES.VALIDATION_FAILED,
          statusCode: 422
        });
      }

      const lines = input.lines.map((line) => {
        if (line.lineType === 'CASH') {
          return { lineType: 'CASH', itemName: 'Cash donation', quantity: 1, unit: 'KES', declaredValue: line.declaredValue };
        }
        const item = catalogById.get(line.itemId);
        return { lineType: 'GOODS', itemId: item.id, itemName: item.name, quantity: line.quantity, unit: item.unit };
      });
      const hasGoods = lines.some((line) => line.lineType === 'GOODS');
      const hasCash = lines.some((line) => line.lineType === 'CASH');

      const data = {
        donorUserId: auth.user.id,
        donorName: input.donorName,
        donorPhoneEncrypted: encryptString(input.donorPhone),
        donorPhoneHash: blindIndex(input.donorPhone),
        donorPhoneLast4: input.donorPhone.slice(-4),
        kind: hasGoods && hasCash ? 'MIXED' : hasCash ? 'CASH' : 'GOODS',
        lines,
        expiresAt: new Date(now.getTime() + DECLARATION_TTL_MS)
      };

      for (let attempt = 0; ; attempt += 1) {
        try {
          return toDeclaration(await repository.create({ ...data, referenceCode: newReferenceCode() }));
        } catch (error) {
          // A reference-code collision is vanishingly rare; anything else is a real failure.
          const collision = error?.code === 'P2002' && String(error.meta?.target ?? '').includes('referenceCode');
          if (!collision || attempt >= 4) throw error;
        }
      }
    },

    async list(auth, query) {
      assertRecordAccess(auth);
      const result = await repository.list({ ...query, now: clock() });
      return { ...result, items: result.items.map(toDeclaration) };
    },

    async verify(auth, id, input, auditContext) {
      assertRecordAccess(auth);
      const now = clock();
      const { donation, referenceCode } = await database.$transaction(async (transaction) => {
        const declaration = await transaction.physicalDonationDeclaration.findUnique({ where: { id } });
        if (!declaration) throw notFound();
        if (!isOpen(declaration, now)) {
          throw new ConflictError('This declaration has already been verified or has expired.');
        }
        const donorProfile = await transaction.donorProfile.findUnique({
          where: { userId: declaration.donorUserId },
          select: { id: true }
        });

        const physicalDonations = createPhysicalDonationsService(createPhysicalDonationsRepository(transaction));
        const created = await physicalDonations.create(auth, {
          donorName: declaration.donorName,
          donorPhone: decryptString(declaration.donorPhoneEncrypted),
          donorProfileId: donorProfile?.id,
          kind: input.kind,
          lines: input.lines
        });

        // Claim last: a second clerk verifying the same declaration blocks on this row, then sees
        // it is no longer OPEN, and the whole transaction (including its receipt) rolls back.
        const claimed = await transaction.physicalDonationDeclaration.updateMany({
          where: { id, status: 'OPEN' },
          data: { status: 'VERIFIED', verifiedAt: now, physicalDonationId: created.id }
        });
        if (claimed.count !== 1) throw new ConflictError('Another clerk has just verified this declaration.');
        return { donation: created, referenceCode: declaration.referenceCode };
      });

      await audit.recordFromContext(auditContext, {
        action: 'PHYSICAL_DECLARATION_VERIFIED',
        entityType: 'PHYSICAL_DONATION_DECLARATION',
        entityId: id,
        reason: 'Clerk verified a donor declaration into a receipt awaiting donor confirmation',
        metadata: { referenceCode, physicalDonationId: donation.id }
      });
      return donation;
    }
  };
}

export const physicalDeclarationsService = createPhysicalDeclarationsService();
