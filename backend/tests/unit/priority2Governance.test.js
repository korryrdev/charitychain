import express from 'express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { generatePrivateKey, privateKeyToAccount, sign } from 'viem/accounts';
import { prisma } from '@charitychain/database';
import { PERMISSIONS } from '../../src/constants/permissions.js';
import { ROLES } from '../../src/constants/roles.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createCasesRouter } from '../../src/modules/cases/cases.routes.js';
import { CasesService, computeReleaseAuthDigest } from '../../src/modules/cases/cases.service.js';

function createTestWallet() {
  const privateKey = generatePrivateKey();
  return { privateKey, address: privateKeyToAccount(privateKey).address };
}

function buildApp(authPayload, service) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = authPayload;
    next();
  });
  app.use('/cases', createCasesRouter(service));
  app.use(errorHandler);
  return app;
}

describe('Priority 2: SignatoryRegistry enforcement & SUBGROUP_REP scoping', () => {
  it('enforces SignatoryRegistry and configured signatory wallets on authorizeRelease', async () => {
    const sigWallet1 = createTestWallet();
    const sigWallet2 = createTestWallet();
    const rogueWallet = createTestWallet();
    const submitterId = randomUUID();
    const approverId = randomUUID();

    const subgroup = await prisma.subgroup.create({
      data: {
        code: `SG-P2-${Date.now()}`,
        name: 'Priority 2 Governance Subgroup',
        repUserId: submitterId,
      },
    });

    const registeredSet = new Set([
      sigWallet1.address.toLowerCase(),
      sigWallet2.address.toLowerCase(),
    ]);

    const onChainService = new CasesService({
      blockchain: {
        enabled: true,
        rpcUrl: 'http://127.0.0.1:8545',
        contracts: {
          signatoryRegistry: '0x5555555555555555555555555555555555555555',
          caseWorkflow: '0x3333333333333333333333333333333333333333',
        },
        signatoryWallets: [],
      },
      signatoryVerifier: async (addresses) => {
        for (const addr of addresses) {
          if (!registeredSet.has(addr.toLowerCase())) {
            throw new (await import('../../src/errors/AuthorizationError.js')).AuthorizationError(
              `Wallet "${addr}" is not an active Executive Committee signatory.`
            );
          }
        }
      },
    });

    const created = await onChainService.createCase({
      subGroupId: subgroup.id,
      studentName: 'Brian Kiprop',
      studentRegNo: `CT202/${String(Date.now()).slice(-6)}/24`,
      needCategory: 'FEES',
      requestedAmount: '2500.00',
      justification: 'Fee balance clearance before exams.',
      hasConsent: true,
      createdByUserId: submitterId,
      scopedRepUserId: submitterId,
    });
    await onChainService.submitCase(created.id, submitterId, { scopedRepUserId: submitterId });
    await onChainService.recordDecision(
      created.id,
      { decision: 'APPROVED', approvedAmount: '2000.00' },
      approverId
    );

    const deadline = Math.floor(Date.now() / 1000) + 3600;
    const digest = computeReleaseAuthDigest({
      caseId: created.id,
      amountMinor: 200000n,
      nonce: 0,
      deadline,
      verifyingContract: '0x3333333333333333333333333333333333333333',
    });

    const rogueSig = await sign({ hash: digest, privateKey: rogueWallet.privateKey, to: 'hex' });
    const validSig1 = await sign({ hash: digest, privateKey: sigWallet1.privateKey, to: 'hex' });
    const validSig2 = await sign({ hash: digest, privateKey: sigWallet2.privateKey, to: 'hex' });

    await expect(
      onChainService.authorizeRelease(
        created.id,
        {
          amountMinor: 200000n,
          nonce: 0,
          deadline,
          signer: rogueWallet.address,
          signature: rogueSig,
        },
        approverId
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    const authorized = await onChainService.authorizeRelease(
      created.id,
      {
        amountMinor: 200000n,
        nonce: 0,
        deadline,
        signatures: [validSig1, validSig2],
      },
      approverId
    );
    expect(authorized.state).toBe('AUTHORIZED');

    // Also test offline allowlist enforcement when blockchain is disabled
    const allowlistService = new CasesService({
      blockchain: {
        enabled: false,
        contracts: {},
        signatoryWallets: [sigWallet1.address.toLowerCase(), sigWallet2.address.toLowerCase()],
      },
    });
    await expect(
      allowlistService.verifySignatories([rogueWallet.address])
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      allowlistService.verifySignatories([sigWallet1.address, sigWallet2.address])
    ).resolves.toBeUndefined();
  });

  it('scopes SUBGROUP_REP routes to their assigned sub-group and blocks ad-hoc sub-group creation', async () => {
    const repUserId = '11111111-1111-4111-8111-111111111111';
    const otherSubgroupId = '22222222-2222-4222-8222-222222222222';
    const ownSubgroupId = '33333333-3333-4333-8333-333333333333';

    const mockService = {
      listSubgroups: vi.fn().mockResolvedValue([{ id: ownSubgroupId, code: 'ENG', name: 'Engineering', repUserId }]),
      createSubgroup: vi.fn().mockResolvedValue({ id: otherSubgroupId, code: 'SCI', name: 'Science' }),
      listCases: vi.fn().mockResolvedValue([]),
      createCase: vi.fn().mockResolvedValue({ id: 'case-own' }),
      submitCase: vi.fn().mockResolvedValue({ id: 'case-own', state: 'SUBMITTED' }),
      getCase: vi.fn().mockResolvedValue({ id: 'case-own' }),
    };

    const repApp = buildApp(
      {
        user: { id: repUserId },
        roles: [ROLES.SUBGROUP_REP],
        permissions: [
          PERMISSIONS.CASE_CREATE,
          PERMISSIONS.CASE_READ,
          PERMISSIONS.CASE_UPDATE_DRAFT,
          PERMISSIONS.CASE_SUBMIT,
        ],
      },
      mockService
    );

    const subRes = await request(repApp).get('/cases/subgroups');
    expect(subRes.status).toBe(200);
    expect(mockService.listSubgroups).toHaveBeenCalledWith({ repUserId });

    const listRes = await request(repApp).get('/cases');
    expect(listRes.status).toBe(200);
    expect(mockService.listCases).toHaveBeenCalledWith(expect.objectContaining({ repUserId }));

    // SUBGROUP_REP cannot create official sub-groups ad hoc
    const createSubRes = await request(repApp)
      .post('/cases/subgroups')
      .send({ code: 'NEW', name: 'Unauthorized Subgroup' });
    expect(createSubRes.status).toBe(403);

    // SUBGROUP_REP creates/submits passes scopedRepUserId into service
    const createCaseRes = await request(repApp).post('/cases').send({
      subGroupId: ownSubgroupId,
      studentName: 'Jane Wanjiku',
      studentRegNo: 'CT201/123456/24',
      needCategory: 'FEES',
      requestedAmount: 1500,
      justification: 'Semester fees arrears verification.',
    });
    expect(createCaseRes.status).toBe(201);
    expect(mockService.createCase).toHaveBeenCalledWith(
      expect.objectContaining({ scopedRepUserId: repUserId })
    );

    // Real CasesService rejects cross-subgroup case creation for scoped SUBGROUP_REP
    const realService = new CasesService();
    const otherSg = await prisma.subgroup.create({
      data: {
        code: `SG-OTHER-${Date.now()}`,
        name: 'Other Rep Subgroup',
        repUserId: randomUUID(),
      },
    });
    await expect(
      realService.createCase({
        subGroupId: otherSg.id,
        studentName: 'Cross Subgroup Student',
        studentRegNo: `CT203/${String(Date.now()).slice(-6)}/24`,
        needCategory: 'UPKEEP',
        requestedAmount: '1000.00',
        justification: 'Cross-subgroup attempt should fail.',
        createdByUserId: repUserId,
        scopedRepUserId: repUserId,
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    // Committee Member CAN create official sub-groups
    const committeeApp = buildApp(
      {
        user: { id: randomUUID() },
        roles: [ROLES.COMMITTEE_MEMBER],
        permissions: [PERMISSIONS.CASE_DECIDE, PERMISSIONS.CASE_READ],
      },
      mockService
    );
    const allowedSubRes = await request(committeeApp)
      .post('/cases/subgroups')
      .send({ code: 'SCI', name: 'Faculty of Science', repUserId });
    expect(allowedSubRes.status).toBe(201);
    expect(mockService.createSubgroup).toHaveBeenCalledWith({
      code: 'SCI',
      name: 'Faculty of Science',
      repUserId,
    });
  });
});
