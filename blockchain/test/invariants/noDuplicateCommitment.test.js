import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deployFullSuite, signCaseRelease } from '../fixtures/deployFixture.js';

describe('Invariants: Immutability, Ceilings, Nonces & No Direct ETH', () => {
  it('enforces CaseWorkflow state machine, no double authorization, nonce replay lock, and disbursement cap', async () => {
    const { conn, web3, accounts, contracts } = await deployFullSuite();
    const { relayer, sig1, sig2 } = accounts;
    const { caseWorkflow } = contracts;

    const caseId = web3.utils.keccak256('malkia:v1:case:invariant-1');
    await caseWorkflow.methods
      .submitCase(caseId, '0x' + '11'.repeat(32), '0x' + '22'.repeat(32), web3.utils.utf8ToHex('UPK'), 100000)
      .send({ from: relayer, gas: '500000' });

    // Cannot skip directly to AUTHORIZED before APPROVED
    const chainId = Number(await web3.eth.getChainId());
    const latest = await web3.eth.getBlock('latest');
    const deadline = Number(latest.timestamp) + 3600;
    const sigA = await signCaseRelease({
      conn,
      workflowAddress: caseWorkflow.options.address,
      chainId,
      caseId,
      amountMinor: 100000,
      nonce: 0,
      deadline,
      signer: sig1
    });
    const sigB = await signCaseRelease({
      conn,
      workflowAddress: caseWorkflow.options.address,
      chainId,
      caseId,
      amountMinor: 100000,
      nonce: 0,
      deadline,
      signer: sig2
    });
    await assert.rejects(async () => {
      await caseWorkflow.methods
        .authorizeRelease(caseId, 100000, 0, deadline, [sigA, sigB])
        .send({ from: relayer, gas: '500000' });
    });

    // Cannot approve above requestedAmountMinor
    await assert.rejects(async () => {
      await caseWorkflow.methods
        .recordDecision(caseId, 2, 100001, '0x' + '33'.repeat(32))
        .send({ from: relayer, gas: '400000' });
    });

    await caseWorkflow.methods
      .recordDecision(caseId, 2, 80000, '0x' + '33'.repeat(32))
      .send({ from: relayer, gas: '400000' });

    // Cannot authorize above approvedAmountMinor
    const overSigA = await signCaseRelease({
      conn,
      workflowAddress: caseWorkflow.options.address,
      chainId,
      caseId,
      amountMinor: 80001,
      nonce: 0,
      deadline,
      signer: sig1
    });
    const overSigB = await signCaseRelease({
      conn,
      workflowAddress: caseWorkflow.options.address,
      chainId,
      caseId,
      amountMinor: 80001,
      nonce: 0,
      deadline,
      signer: sig2
    });
    await assert.rejects(async () => {
      await caseWorkflow.methods
        .authorizeRelease(caseId, 80001, 0, deadline, [overSigA, overSigB])
        .send({ from: relayer, gas: '500000' });
    });

    // Valid authorization for approved 80000 succeeds once; second authorization / replay reverts
    const authSigA = await signCaseRelease({
      conn,
      workflowAddress: caseWorkflow.options.address,
      chainId,
      caseId,
      amountMinor: 80000,
      nonce: 0,
      deadline,
      signer: sig1
    });
    const authSigB = await signCaseRelease({
      conn,
      workflowAddress: caseWorkflow.options.address,
      chainId,
      caseId,
      amountMinor: 80000,
      nonce: 0,
      deadline,
      signer: sig2
    });
    await caseWorkflow.methods
      .authorizeRelease(caseId, 80000, 0, deadline, [authSigA, authSigB])
      .send({ from: relayer, gas: '500000' });
    await assert.rejects(async () => {
      await caseWorkflow.methods
        .authorizeRelease(caseId, 80000, 1, deadline, [authSigA, authSigB])
        .send({ from: relayer, gas: '500000' });
    });

    // Disbursed cannot exceed approved/authorized ceiling
    await assert.rejects(async () => {
      await caseWorkflow.methods
        .recordDisbursement(caseId, 80001, '0x' + '44'.repeat(32), 'cid', '0x' + '55'.repeat(32))
        .send({ from: relayer, gas: '400000' });
    });

    // Cannot close before DISBURSED or REJECTED
    await assert.rejects(async () => {
      await caseWorkflow.methods.closeCase(caseId).send({ from: relayer, gas: '300000' });
    });

    // Cannot move backward from AUTHORIZED -> UNDER_REVIEW
    await assert.rejects(async () => {
      await caseWorkflow.methods
        .recordDecision(caseId, 1, 80000, '0x' + '33'.repeat(32))
        .send({ from: relayer, gas: '400000' });
    });
  });

  it('rejects duplicate commitments, duplicate daily anchors, invalid quarters, and direct ETH transfers', async () => {
    const { web3, accounts, contracts } = await deployFullSuite();
    const { admin, relayer } = accounts;
    const {
      evidenceRegistry,
      periodAnchor,
      donationLedger,
      caseWorkflow,
      signatoryRegistry,
      chainlinkFx,
      integrityMonitor
    } = contracts;

    const subject = web3.utils.keccak256('subject:dup');
    const c1 = web3.utils.keccak256('commitment:1');
    await evidenceRegistry.methods.anchor(c1, subject, '0x' + '00'.repeat(32)).send({ from: admin, gas: '300000' });
    await assert.rejects(async () => {
      await evidenceRegistry.methods.anchor(c1, subject, c1).send({ from: admin, gas: '300000' });
    });

    const day = 20261204;
    const root = '0x' + 'aa'.repeat(32);
    await periodAnchor.methods.anchorDaily(day, root).send({ from: relayer, gas: '300000' });
    await assert.rejects(async () => {
      await periodAnchor.methods.anchorDaily(day, root).send({ from: relayer, gas: '300000' });
    });
    await assert.rejects(async () => {
      await periodAnchor.methods.anchorReport(2026, 5, root, root).send({ from: relayer, gas: '300000' });
    });

    // Non-custody ETH rejection across all contracts
    for (const contract of [
      donationLedger,
      caseWorkflow,
      periodAnchor,
      signatoryRegistry,
      evidenceRegistry,
      chainlinkFx,
      integrityMonitor
    ]) {
      await assert.rejects(async () => {
        await web3.eth.sendTransaction({
          from: admin,
          to: contract.options.address,
          value: web3.utils.toWei('0.01', 'ether'),
          gas: '100000'
        });
      });
    }
  });
});
