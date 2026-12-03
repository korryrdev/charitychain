import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deployFullSuite } from '../fixtures/deployFixture.js';

describe('Invariants: Strict Role Gating & Pause Controls', () => {
  it('blocks unauthorized writers and pauses state transitions across notary contracts', async () => {
    const { web3, accounts, contracts } = await deployFullSuite();
    const { admin, relayer, outsider } = accounts;
    const {
      evidenceRegistry,
      donationLedger,
      caseWorkflow,
      periodAnchor,
      integrityMonitor
    } = contracts;

    const commitment = web3.utils.keccak256('unauth-commitment');
    const subject = web3.utils.keccak256('unauth-subject');
    await assert.rejects(async () => {
      await evidenceRegistry.methods
        .anchor(commitment, subject, '0x' + '00'.repeat(32))
        .send({ from: outsider, gas: '300000' });
    });

    const donationId = web3.utils.keccak256('unauth-donation');
    await assert.rejects(async () => {
      await donationLedger.methods
        .recordDonation(donationId, {
          sourceRefHash: '0x' + '11'.repeat(32),
          donorRef: '0x' + '22'.repeat(32),
          amountMinor: 1000,
          currency: web3.utils.utf8ToHex('KES'),
          channel: 0,
          recordedAt: 1762780000,
          evidenceCid: '',
          evidenceHash: '0x' + '00'.repeat(32)
        })
        .send({ from: outsider, gas: '400000' });
    });

    const caseId = web3.utils.keccak256('unauth-case');
    await assert.rejects(async () => {
      await caseWorkflow.methods
        .submitCase(caseId, '0x' + '11'.repeat(32), '0x' + '22'.repeat(32), web3.utils.utf8ToHex('FEE'), 5000)
        .send({ from: outsider, gas: '400000' });
    });

    await assert.rejects(async () => {
      await periodAnchor.methods
        .anchorDaily(20261205, '0x' + 'aa'.repeat(32))
        .send({ from: outsider, gas: '300000' });
    });

    // Pause blocks even authorized relayer writes until unpaused
    await periodAnchor.methods.pause().send({ from: admin, gas: '200000' });
    await assert.rejects(async () => {
      await periodAnchor.methods
        .anchorDaily(20261205, '0x' + 'aa'.repeat(32))
        .send({ from: relayer, gas: '300000' });
    });
    await periodAnchor.methods.unpause().send({ from: admin, gas: '200000' });
    await periodAnchor.methods
      .anchorDaily(20261205, '0x' + 'aa'.repeat(32))
      .send({ from: relayer, gas: '300000' });

    await integrityMonitor.methods.pause().send({ from: admin, gas: '200000' });
    await assert.rejects(async () => {
      await integrityMonitor.methods.requestCheck(20261205).send({ from: relayer, gas: '300000' });
    });
  });
});
