import { Prisma } from '@prisma/client';
import { ConflictError } from '../../errors/ConflictError.js';
import { auditLogsService } from '../auditLogs/auditLogs.service.js';
import { recognitionService } from '../recognition/recognition.service.js';
import { fxFeedService } from '../../integrations/chainlink/fxFeed.service.js';
import { computeDonorRef, computeSourceRefHash } from '../../security/donorReference.js';
import { donationAllocationService } from './donationAllocation.service.js';
import { donationReceiptService } from './donationReceipt.service.js';
import {
  createTrackingCredentials,
  createTrackingSecret,
  verifyTrackingSecret
} from './donationTracking.service.js';
import { toMoneyDonation, toTrackedDonation } from './moneyDonations.mapper.js';
import { DonationNotFoundError, DonationStateError } from './moneyDonations.errors.js';
import {
  assertCanReadDonation,
  assertDonationOwner,
  assertDonationTransition
} from './moneyDonations.policy.js';
import { moneyDonationsRepository } from './moneyDonations.repository.js';

function requireDonation(donation) {
  if (!donation) throw new DonationNotFoundError();
  return donation;
}

export function createMoneyDonationsService({
  repository = moneyDonationsRepository,
  allocations = donationAllocationService,
  receipts = donationReceiptService,
  recognition = recognitionService,
  audit = auditLogsService,
  fxFeed = fxFeedService
} = {}) {
  async function transition(id, nextStatus, data) {
    const donation = requireDonation(await repository.findById(id));
    assertDonationTransition(donation.status, nextStatus);
    return repository.transition(id, donation.status, nextStatus, data);
  }

  return {
    async create(auth, input, idempotencyKey) {
      const donor = await repository.findDonorProfile(auth.user.id);
      if (!donor) throw new DonationNotFoundError();
      const tracking = createTrackingCredentials(`${donor.id}:${idempotencyKey}`);
      try {
        const donation = await repository.create({
          donorProfileId: donor.id,
          amount: new Prisma.Decimal(input.amount),
          currency: input.currency ?? 'KES',
          channel: input.channel,
          purpose: input.purpose,
          purposeReference: input.purposeReference,
          trackingId: tracking.trackingId,
          trackingSecretHash: tracking.secretHash,
          idempotencyKey
        });
        return { donation: toMoneyDonation(donation), verificationSecret: tracking.secret };
      } catch (error) {
        if (error.code !== 'P2002') throw error;
        const existing = await repository.findByIdempotency(donor.id, idempotencyKey);
        if (!existing) throw new ConflictError('Donation identifier conflict. Please retry.');
        return { donation: toMoneyDonation(existing), verificationSecret: tracking.secret };
      }
    },
    async get(auth, donationId) {
      const donation = requireDonation(await repository.findById(donationId));
      assertCanReadDonation(auth, donation);
      return toMoneyDonation(donation);
    },
    async receiptDocument(auth, donationId) {
      const donation = requireDonation(await repository.findById(donationId));
      assertCanReadDonation(auth, donation);
      if (!donation.receipt) throw new DonationStateError('A receipt is available only after reconciliation.');
      return receipts.document(donation);
    },
    async verifyReceipt(auth, donationId) {
      const donation = requireDonation(await repository.findById(donationId));
      assertCanReadDonation(auth, donation);
      if (!donation.receipt) throw new DonationStateError('A receipt is available only after reconciliation.');
      return receipts.verify(donation);
    },
    async listMine(auth, query) {
      const donor = await repository.findDonorProfile(auth.user.id);
      if (!donor) throw new DonationNotFoundError();
      const result = await repository.listForDonor(donor.id, query);
      return { ...result, items: result.items.map(toMoneyDonation) };
    },
    async statementDocument(auth, query = {}) {
      const donor = await repository.findDonorProfile(auth.user.id);
      if (!donor) throw new DonationNotFoundError();
      const items =
        typeof repository.listAllForDonor === 'function'
          ? await repository.listAllForDonor(donor.id, { status: query.status })
          : (await repository.listForDonor(donor.id, { page: 1, pageSize: 100, status: query.status })).items;
      return {
        donorName: donor.user?.name ?? auth.user?.name ?? null,
        donorEmail: donor.user?.email ?? auth.user?.email ?? null,
        statusFilter: query.status ?? 'ALL',
        generatedAt: new Date().toISOString(),
        items: items.map(toMoneyDonation)
      };
    },
    async reissueVerificationSecret(auth, donationId, auditContext) {
      const donation = requireDonation(await repository.findById(donationId));
      assertDonationOwner(auth, donation);
      const { secret, secretHash } = createTrackingSecret();
      // One UPDATE swaps the hash, so the previous secret stops verifying immediately.
      await repository.replaceTrackingSecretHash(donation.id, secretHash);
      // The secret itself must never reach the audit trail; only the fact that it rotated.
      await audit.recordFromContext(auditContext, {
        action: 'DONATION_VERIFICATION_SECRET_REISSUED',
        entityType: 'MONEY_DONATION',
        entityId: donation.id,
        reason: 'Donor reissued the donation verification secret',
        metadata: { trackingId: donation.trackingId }
      });
      return { donationId: donation.id, trackingId: donation.trackingId, verificationSecret: secret };
    },
    async track(trackingId, secret) {
      const donation = requireDonation(await repository.findByTrackingId(trackingId));
      if (!verifyTrackingSecret(secret, donation.trackingSecretHash)) throw new DonationNotFoundError();
      return toTrackedDonation(donation);
    },
    requestPayment: (id, providerReference) =>
      transition(id, 'PAYMENT_REQUESTED', { providerReference }),
    markProviderPending: (id) => transition(id, 'PROVIDER_PENDING'),
    async confirm(id, confirmation) {
      const donation = requireDonation(await repository.findById(id));
      if (!new Prisma.Decimal(confirmation.amount).equals(donation.amount)) {
        throw new DonationStateError('Confirmed provider amount does not match the donation amount.');
      }
      assertDonationTransition(donation.status, 'CONFIRMED');
      return repository.transition(id, donation.status, 'CONFIRMED', {
        providerReference: confirmation.providerReference ?? donation.providerReference,
        providerReceipt: confirmation.providerReceipt,
        confirmedAt: confirmation.confirmedAt ?? new Date()
      });
    },
    async reconcile(id) {
      const current = requireDonation(await repository.findById(id));
      const reconciled =
        current.status === 'RECONCILED'
          ? current
          : await transition(id, 'RECONCILED', { reconciledAt: new Date() });
      await allocations.allocate(reconciled, {
        allocationType: 'CENTRAL_POOL',
        targetReference: 'CHARITYCHAIN_CENTRAL_POOL',
        amount: reconciled.amount
      });
      const receipt = await receipts.issue(reconciled);
      const isBaseKes = (reconciled.currency || 'KES').toUpperCase() === 'KES';
      const quote = isBaseKes
        ? null
        : await fxFeed.quoteCurrency({
            amount: Number(reconciled.amount),
            currency: reconciled.currency
          });
      const kesRecognitionAmount = isBaseKes
        ? reconciled.amount
        : new Prisma.Decimal(quote.kesAmount.toFixed(2));
      await recognition.recordMoney(reconciled.donorProfile.userId, reconciled.id, kesRecognitionAmount);
      if (typeof repository.syncPoolLot === 'function' && receipt?.receiptNumber) {
        const totalAmountMinor = isBaseKes
          ? BigInt(new Prisma.Decimal(reconciled.amount).mul(100).toFixed(0))
          : BigInt(quote.kesAmountMinor);
        await repository.syncPoolLot({
          receiptCode: receipt.receiptNumber,
          sourceRefHash: computeSourceRefHash(
            reconciled.providerReceipt || reconciled.providerReference || reconciled.trackingId
          ),
          donorRef: computeDonorRef(reconciled.donorProfile.userId),
          totalAmountMinor,
          channel: reconciled.channel,
          recordedAt: reconciled.confirmedAt
            ? Math.floor(new Date(reconciled.confirmedAt).getTime() / 1000)
            : undefined
        });
      }
      return toMoneyDonation(requireDonation(await repository.findById(id)));
    },
    fail: (id, failureCode, failureReason) =>
      transition(id, 'FAILED', { failureCode, failureReason }),
    async reverse(id) {
      const original = requireDonation(await repository.findById(id));
      const reversed =
        original.status === 'REVERSED'
          ? original
          : await (async () => {
              assertDonationTransition(original.status, 'REVERSED');
              return repository.transition(id, original.status, 'REVERSED', {
                reversedAt: new Date()
              });
            })();
      await repository.reverseAllocations(id);
      await receipts.void(id);
      if (typeof repository.removeUnallocatedPoolLot === 'function' && original.receipt?.receiptNumber) {
        await repository.removeUnallocatedPoolLot(original.receipt.receiptNumber);
      }
      if (original.status === 'RECONCILED' || original.status === 'REVERSED') {
        await recognition.removeMoney(original.donorProfile.userId, original.id);
      }
      return toMoneyDonation(reversed);
    }
  };
}

export const moneyDonationsService = createMoneyDonationsService();
