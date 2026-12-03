import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deployFullSuite, signCaseRelease } from '../fixtures/deployFixture.js';

describe('Integration: End-to-End CharityChain Audit Flow', () => {
  it('notarizes donation, authorizes 2-of-3 release, records split disbursements, anchors digest & verifies integrity', async () => {
    const { conn, web3, accounts, contracts } = await deployFullSuite();
    const { relayer, sig1, sig2, oracle } = accounts;
    const {
      donationLedger,
      caseWorkflow,
      evidenceRegistry,
      periodAnchor,
      integrityMonitor
    } = contracts;

    // 1. Record donation
    const donationId = web3.utils.keccak256('malkia:v1:donation:d1a2b3c4-0000-0000-0000-000000000001');
    await donationLedger.methods
      .recordDonation(donationId, {
        sourceRefHash: '0x' + '11'.repeat(32),
        donorRef: '0x' + '22'.repeat(32),
        amountMinor: 500000,
        currency: web3.utils.utf8ToHex('KES'),
        channel: 0,
        recordedAt: 1762780000,
        evidenceCid: 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi',
        evidenceHash: '0x' + '33'.repeat(32)
      })
      .send({ from: relayer, gas: '500000' });
    assert.equal(await donationLedger.methods.isRecorded(donationId).call(), true);

    // 2. Submit case -> Approve -> 2-of-3 Authorize -> Partial + Final Disbursement -> Close
    const caseId = web3.utils.keccak256('malkia:v1:case:c1a2b3c4-0000-0000-0000-000000000001');
    await caseWorkflow.methods
      .submitCase(caseId, '0x' + '44'.repeat(32), '0x' + '55'.repeat(32), web3.utils.utf8ToHex('FEE'), 400000)
      .send({ from: relayer, gas: '600000' });
    await caseWorkflow.methods
      .recordDecision(caseId, 2, 400000, '0x' + '66'.repeat(32))
      .send({ from: relayer, gas: '400000' });

    const chainId = Number(await web3.eth.getChainId());
    const latest = await web3.eth.getBlock('latest');
    const deadline = Number(latest.timestamp) + 3600;
    const auth1 = await signCaseRelease({
      conn,
      workflowAddress: caseWorkflow.options.address,
      chainId,
      caseId,
      amountMinor: 400000,
      nonce: 0,
      deadline,
      signer: sig1
    });
    const auth2 = await signCaseRelease({
      conn,
      workflowAddress: caseWorkflow.options.address,
      chainId,
      caseId,
      amountMinor: 400000,
      nonce: 0,
      deadline,
      signer: sig2
    });
    await caseWorkflow.methods
      .authorizeRelease(caseId, 400000, 0, deadline, [auth1, auth2])
      .send({ from: relayer, gas: '500000' });

    await caseWorkflow.methods
      .recordDisbursement(caseId, 150000, '0x' + '77'.repeat(32), 'bafy1', '0x' + '88'.repeat(32))
      .send({ from: relayer, gas: '500000' });
    await caseWorkflow.methods
      .recordDisbursement(caseId, 250000, '0x' + '99'.repeat(32), 'bafy2', '0x' + 'aa'.repeat(32))
      .send({ from: relayer, gas: '500000' });
    await caseWorkflow.methods.closeCase(caseId).send({ from: relayer, gas: '300000' });

    const finalCase = await caseWorkflow.methods.getCase(caseId).call();
    assert.equal(Number(finalCase.state), 6); // CLOSED
    assert.equal(Number(finalCase.disbursedAmountMinor), 400000);

    // 3. Anchor Evidence + Daily Root + IntegrityMonitor Verification
    const commitment = web3.utils.keccak256('case-closure-evidence');
    await evidenceRegistry.methods
      .anchor(commitment, caseId, '0x' + '00'.repeat(32))
      .send({ from: accounts.admin, gas: '300000' });
    assert.equal(await evidenceRegistry.methods.isAnchored(commitment).call(), true);

    const day = 20261203;
    const root = web3.utils.keccak256('daily-root-20261203');
    await periodAnchor.methods.anchorDaily(day, root).send({ from: relayer, gas: '300000' });

    const req = await integrityMonitor.methods.requestCheck(day).send({ from: relayer, gas: '300000' });
    await integrityMonitor.methods
      .handleCheckResponse(req.events.CheckRequested.returnValues.requestId, day, root)
      .send({ from: oracle, gas: '300000' });
    assert.equal(await integrityMonitor.methods.dailyAlertRaised(day).call(), false);
  });
});
