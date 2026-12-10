import { prisma } from '@charitychain/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '../../src/constants/permissions.js';
import { authService } from '../../src/modules/auth/auth.service.js';
import {
  MAX_OPEN_DECLARATIONS_PER_DONOR,
  createPhysicalDeclarationsService
} from '../../src/modules/physicalDeclarations/physicalDeclarations.service.js';
import { verifyDeclarationSchema } from '../../src/modules/physicalDeclarations/physicalDeclarations.validation.js';

const run = Date.now();
const password = 'Declarations-Strong-Password-42!';
const donorPhone = '254712345678';
let donor;
let clerk;
let secondClerk;
let testCategory;
let item;
const service = createPhysicalDeclarationsService();
const donorAuth = () => ({ user: donor, session: { id: 'decl-donor-session' }, permissions: [PERMISSIONS.DONATION_CREATE] });
const clerkAuth = (user = clerk) => ({ user, session: { id: `decl-${user.id}` }, permissions: [PERMISSIONS.PHYSICAL_DONATION_RECORD] });
const context = (user) => ({ requestId: `decl-${run}`, actorId: user.id, ipAddress: '127.0.0.1' });
const declare = (quantity = 4) =>
  service.create(donorAuth(), {
    donorName: 'Declaring Donor',
    donorPhone,
    lines: [{ lineType: 'GOODS', itemId: item.id, quantity }]
  });

beforeAll(async () => {
  donor = (await authService.register({ name: 'Declaring Donor', email: `decl-donor-${run}@example.test`, password })).user;
  clerk = (await authService.register({ name: 'Desk Clerk One', email: `decl-clerk1-${run}@example.test`, password })).user;
  secondClerk = (await authService.register({ name: 'Desk Clerk Two', email: `decl-clerk2-${run}@example.test`, password })).user;
  testCategory = await prisma.inventoryCategory.create({
    data: { code: `TEST_DECL_${run}`, name: `Test Declaration Goods ${run}` }
  });
  item = await prisma.inventoryItem.create({
    data: {
      categoryId: testCategory.id,
      sku: `TEST-DECL-${run}-BOOKS`,
      name: `Test Exercise Books ${run}`,
      normalizedName: `test exercise books ${run}`,
      unit: 'book',
      active: true
    },
    select: { id: true, name: true, unit: true }
  });
});

afterAll(async () => {
  const ids = [clerk?.id, secondClerk?.id].filter(Boolean);
  if (ids.length) await prisma.physicalDonation.deleteMany({ where: { clerkUserId: { in: ids } } });
  // Clerks keep their (append-only) audit trail, so only the donor, who has none, is removed.
  // Deleting the donor cascades to their declarations.
  if (donor?.id) await prisma.user.deleteMany({ where: { id: donor.id } });
  if (item?.id) await prisma.inventoryItem.deleteMany({ where: { id: item.id } });
  if (testCategory?.id) await prisma.inventoryCategory.deleteMany({ where: { id: testCategory.id } });
});

describe('physical donation declarations', () => {
  it('takes item names and units from the catalog, never from the donor', async () => {
    const declaration = await declare(4);
    expect(declaration.referenceCode).toMatch(/^DEC-[A-HJKMNP-Z2-9]{6}$/);
    expect(declaration).toMatchObject({ kind: 'GOODS', status: 'OPEN', donorPhone: '*******5678' });
    expect(declaration.lines).toEqual([
      { lineType: 'GOODS', itemId: item.id, itemName: item.name, quantity: 4, unit: item.unit }
    ]);

    await expect(
      service.create(donorAuth(), {
        donorName: 'Declaring Donor',
        donorPhone,
        lines: [{ lineType: 'GOODS', itemId: '00000000-0000-4000-8000-000000000000', quantity: 1 }]
      })
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it('lets only clerks list declarations and never exposes the donor phone number', async () => {
    const declaration = await declare(2);
    await expect(service.list(donorAuth(), { page: 1, pageSize: 20 })).rejects.toMatchObject({ statusCode: 403 });

    const listed = await service.list(clerkAuth(), { page: 1, pageSize: 50, search: declaration.referenceCode });
    expect(listed.items.map((entry) => entry.id)).toContain(declaration.id);
    expect(JSON.stringify(listed)).not.toContain(donorPhone);
    expect(listed.items[0].donorPhone).toBe('*******5678');
  });

  it('verifies strictly from the donor declaration, rejects edited counts, and refuses a second verification', async () => {
    const declaration = await declare(6);
    const altered = { kind: 'GOODS', lines: [{ lineType: 'GOODS', itemName: item.name, quantity: 5, unit: item.unit }] };
    await expect(service.verify(clerkAuth(), declaration.id, altered, context(clerk))).rejects.toMatchObject({
      statusCode: 422
    });

    const donation = await service.verify(clerkAuth(), declaration.id, {}, context(clerk));
    expect(donation).toMatchObject({ status: 'DRAFT', donorName: 'Declaring Donor', donorPhone: '*******5678' });
    expect(donation.lines[0].quantity).toBe(6);

    const stored = await prisma.physicalDonation.findUniqueOrThrow({ where: { id: donation.id } });
    expect(stored.clerkUserId).toBe(clerk.id);
    expect(stored.donorProfileId).toBeTruthy();
    const after = await prisma.physicalDonationDeclaration.findUniqueOrThrow({ where: { id: declaration.id } });
    expect(after).toMatchObject({ status: 'VERIFIED', physicalDonationId: donation.id });

    await expect(service.verify(clerkAuth(secondClerk), declaration.id, {}, context(secondClerk))).rejects.toMatchObject({
      statusCode: 409
    });
    expect(await prisma.physicalDonation.count({ where: { clerkUserId: secondClerk.id } })).toBe(0);
  });

  it('rejects a mismatched declaration with a reason, escalates it, and returns replacement context', async () => {
    const declaration = await declare(5);
    const result = await service.reject(
      clerkAuth(),
      declaration.id,
      { reason: 'Donor brought 3 books instead of the 5 declared.' },
      context(clerk)
    );
    expect(result.declaration).toMatchObject({
      id: declaration.id,
      status: 'REJECTED',
      rejectionReason: 'Donor brought 3 books instead of the 5 declared.'
    });
    expect(result.replacementContext).toMatchObject({
      declarationId: declaration.id,
      referenceCode: declaration.referenceCode,
      donorName: 'Declaring Donor',
      donorPhone
    });
    await expect(service.verify(clerkAuth(), declaration.id, {}, context(clerk))).rejects.toMatchObject({
      statusCode: 409
    });
  });

  it('lets exactly one of two simultaneous verifications win', async () => {
    const declaration = await declare(3);
    const counted = { kind: 'GOODS', lines: [{ lineType: 'GOODS', itemName: item.name, quantity: 3, unit: item.unit }] };
    const results = await Promise.allSettled([
      service.verify(clerkAuth(), declaration.id, counted, context(clerk)),
      service.verify(clerkAuth(secondClerk), declaration.id, counted, context(secondClerk))
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const winner = await prisma.physicalDonationDeclaration.findUniqueOrThrow({ where: { id: declaration.id } });
    expect(await prisma.physicalDonation.count({ where: { id: winner.physicalDonationId } })).toBe(1);
  });

  it('hides expired declarations from clerks and refuses to verify them', async () => {
    const declaration = await declare(1);
    const later = createPhysicalDeclarationsService({ clock: () => new Date(Date.now() + 8 * 24 * 60 * 60 * 1000) });
    const listed = await later.list(clerkAuth(), { page: 1, pageSize: 50, search: declaration.referenceCode });
    expect(listed.items).toHaveLength(0);
    await expect(
      later.verify(
        clerkAuth(),
        declaration.id,
        { kind: 'GOODS', lines: [{ lineType: 'GOODS', itemName: item.name, quantity: 1, unit: item.unit }] },
        context(clerk)
      )
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('caps how many open declarations one donor can hold', async () => {
    const open = await prisma.physicalDonationDeclaration.count({ where: { donorUserId: donor.id, status: 'OPEN' } });
    for (let index = open; index < MAX_OPEN_DECLARATIONS_PER_DONOR; index += 1) await declare(1);
    await expect(declare(1)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('does not accept a clerk-supplied donor name or phone when verifying', () => {
    const parsed = verifyDeclarationSchema.safeParse({
      kind: 'GOODS',
      donorPhone: '254799999999',
      lines: [{ lineType: 'GOODS', itemName: 'Bar soap', quantity: 1, unit: 'bar' }]
    });
    expect(parsed.success).toBe(false);
  });
});
