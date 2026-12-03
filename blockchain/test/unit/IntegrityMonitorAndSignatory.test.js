import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deployFullSuite, signRegistryRotation } from '../fixtures/deployFixture.js';

describe('Track A Hardening: IntegrityMonitor & SignatoryRegistry EIP-712', () => {
  it('IntegrityMonitor verifies matching roots, raises alerts on mismatch, and prevents replay/unanchored checks', async () => {
    const { accounts, contracts } = await deployFullSuite();
    const { relayer, oracle, outsider } = accounts;
    const { periodAnchor, integrityMonitor } = contracts;

    const unanchoredDay = 20261201;
    await assert.rejects(async () => {
      await integrityMonitor.methods.requestCheck(unanchoredDay).send({ from: relayer, gas: '300000' });
    });

    const anchoredDay = 20261202;
    const goodRoot = '0x' + 'ab'.repeat(32);
    await periodAnchor.methods.anchorDaily(anchoredDay, goodRoot).send({ from: relayer, gas: '300000' });

    const reqTx = await integrityMonitor.methods
      .requestCheck(anchoredDay)
      .send({ from: relayer, gas: '300000' });
    const reqId = reqTx.events.CheckRequested.returnValues.requestId;
    assert.equal(await integrityMonitor.methods.isOpen(reqId).call(), true);
    assert.equal(await integrityMonitor.methods.anchorOf(anchoredDay).call(), goodRoot);

    const matchTx = await integrityMonitor.methods
      .handleCheckResponse(reqId, anchoredDay, goodRoot)
      .send({ from: oracle, gas: '300000' });
    assert.ok(matchTx.events.IntegrityVerified);
    assert.equal(await integrityMonitor.methods.dailyAlertRaised(anchoredDay).call(), false);
    assert.equal(await integrityMonitor.methods.isOpen(reqId).call(), false);

    // Double fulfillment must revert
    await assert.rejects(async () => {
      await integrityMonitor.methods
        .handleCheckResponse(reqId, anchoredDay, goodRoot)
        .send({ from: oracle, gas: '300000' });
    });

    // Mismatched root triggers alert
    const badReqTx = await integrityMonitor.methods
      .requestCheck(anchoredDay)
      .send({ from: relayer, gas: '300000' });
    const badReqId = badReqTx.events.CheckRequested.returnValues.requestId;
    const wrongRoot = '0x' + 'cd'.repeat(32);

    // Unauthorized oracle blocked
    await assert.rejects(async () => {
      await integrityMonitor.methods
        .handleCheckResponse(badReqId, anchoredDay, wrongRoot)
        .send({ from: outsider, gas: '300000' });
    });

    const alertTx = await integrityMonitor.methods
      .handleCheckResponse(badReqId, anchoredDay, wrongRoot)
      .send({ from: oracle, gas: '300000' });
    assert.ok(alertTx.events.IntegrityAlert);
    assert.equal(await integrityMonitor.methods.dailyAlertRaised(anchoredDay).call(), true);
  });

  it('SignatoryRegistry rotates signatories with EIP-712 nonce/deadline, blocks replays, and enforces quorum floor', async () => {
    const { conn, web3, accounts, contracts } = await deployFullSuite();
    const { sig1, sig2, outsider, fourthSig } = accounts;
    const { signatoryRegistry } = contracts;

    const latest = await web3.eth.getBlock('latest');
    const chainId = Number(await web3.eth.getChainId());
    const deadline = Number(latest.timestamp) + 3600;

    // Add 4th signatory with 2 existing EIP-712 signatures
    const addNonce = Number(await signatoryRegistry.methods.nonce().call());
    const addSig1 = await signRegistryRotation({
      conn,
      registryAddress: signatoryRegistry.options.address,
      chainId,
      action: 'add',
      signatory: fourthSig,
      nonce: addNonce,
      deadline,
      signer: sig1
    });
    const addSig2 = await signRegistryRotation({
      conn,
      registryAddress: signatoryRegistry.options.address,
      chainId,
      action: 'add',
      signatory: fourthSig,
      nonce: addNonce,
      deadline,
      signer: sig2
    });

    await signatoryRegistry.methods
      .addSignatory(fourthSig, deadline, [addSig1, addSig2])
      .send({ from: outsider, gas: '400000' });
    assert.equal(await signatoryRegistry.methods.isSignatory(fourthSig).call(), true);
    assert.equal(Number(await signatoryRegistry.methods.signatoryCount().call()), 4);
    assert.equal(Number(await signatoryRegistry.methods.nonce().call()), addNonce + 1);
    assert.equal((await signatoryRegistry.methods.getSignatories().call()).length, 4);

    // Expired deadline must revert
    const expiredDeadline = Number(latest.timestamp) - 10;
    const expiredSig1 = await signRegistryRotation({
      conn,
      registryAddress: signatoryRegistry.options.address,
      chainId,
      action: 'remove',
      signatory: fourthSig,
      nonce: addNonce + 1,
      deadline: expiredDeadline,
      signer: sig1
    });
    const expiredSig2 = await signRegistryRotation({
      conn,
      registryAddress: signatoryRegistry.options.address,
      chainId,
      action: 'remove',
      signatory: fourthSig,
      nonce: addNonce + 1,
      deadline: expiredDeadline,
      signer: sig2
    });
    await assert.rejects(async () => {
      await signatoryRegistry.methods
        .removeSignatory(fourthSig, expiredDeadline, [expiredSig1, expiredSig2])
        .send({ from: outsider, gas: '400000' });
    });

    // Remove 4th signatory validly
    const remNonce = Number(await signatoryRegistry.methods.nonce().call());
    const remSig1 = await signRegistryRotation({
      conn,
      registryAddress: signatoryRegistry.options.address,
      chainId,
      action: 'remove',
      signatory: fourthSig,
      nonce: remNonce,
      deadline,
      signer: sig1
    });
    const remSig2 = await signRegistryRotation({
      conn,
      registryAddress: signatoryRegistry.options.address,
      chainId,
      action: 'remove',
      signatory: fourthSig,
      nonce: remNonce,
      deadline,
      signer: sig2
    });
    await signatoryRegistry.methods
      .removeSignatory(fourthSig, deadline, [remSig1, remSig2])
      .send({ from: outsider, gas: '400000' });
    assert.equal(await signatoryRegistry.methods.isSignatory(fourthSig).call(), false);

    // Replay of the exact add signatures after removal must revert because nonce advanced
    await assert.rejects(async () => {
      await signatoryRegistry.methods
        .addSignatory(fourthSig, deadline, [addSig1, addSig2])
        .send({ from: outsider, gas: '400000' });
    });

    // Remove down to quorum floor (2), then blocking dropping below 2
    const n2 = Number(await signatoryRegistry.methods.nonce().call());
    const remThird1 = await signRegistryRotation({
      conn,
      registryAddress: signatoryRegistry.options.address,
      chainId,
      action: 'remove',
      signatory: accounts.sig3,
      nonce: n2,
      deadline,
      signer: sig1
    });
    const remThird2 = await signRegistryRotation({
      conn,
      registryAddress: signatoryRegistry.options.address,
      chainId,
      action: 'remove',
      signatory: accounts.sig3,
      nonce: n2,
      deadline,
      signer: sig2
    });
    await signatoryRegistry.methods
      .removeSignatory(accounts.sig3, deadline, [remThird1, remThird2])
      .send({ from: outsider, gas: '400000' });
    assert.equal(Number(await signatoryRegistry.methods.signatoryCount().call()), 2);

    const n3 = Number(await signatoryRegistry.methods.nonce().call());
    const remTooFar1 = await signRegistryRotation({
      conn,
      registryAddress: signatoryRegistry.options.address,
      chainId,
      action: 'remove',
      signatory: sig2,
      nonce: n3,
      deadline,
      signer: sig1
    });
    const remTooFar2 = await signRegistryRotation({
      conn,
      registryAddress: signatoryRegistry.options.address,
      chainId,
      action: 'remove',
      signatory: sig2,
      nonce: n3,
      deadline,
      signer: sig2
    });
    await assert.rejects(async () => {
      await signatoryRegistry.methods
        .removeSignatory(sig2, deadline, [remTooFar1, remTooFar2])
        .send({ from: outsider, gas: '400000' });
    });
  });
});
