'use strict';

import { createRequire } from 'node:module';
import { web3Config } from './web3.config.js';
import { BlockchainError } from './blockchain.errors.js';

const require = createRequire(import.meta.url);

function loadAbi(contractName) {
  const artifact = require(`@charitychain/shared/abis/${contractName}.json`);
  return Object.freeze(artifact.abi);
}

export const CONTRACT_ABIS = Object.freeze({
  EvidenceRegistry: loadAbi('EvidenceRegistry'),
  DonationLedger: loadAbi('DonationLedger'),
  CaseWorkflow: loadAbi('CaseWorkflow'),
  PeriodAnchor: loadAbi('PeriodAnchor'),
  SignatoryRegistry: loadAbi('SignatoryRegistry'),
  IntegrityMonitor: loadAbi('IntegrityMonitor'),
  ChainlinkFxAndAutomation: loadAbi('ChainlinkFxAndAutomation')
});

function resolveContract(web3, { contractName, abi, address }) {
  if (!address) {
    throw new BlockchainError(`${contractName} contract address is not configured.`, {
      retryable: false
    });
  }
  if (!web3.utils.isAddress(address)) {
    throw new BlockchainError(`${contractName} contract address is invalid.`, {
      retryable: false
    });
  }
  return new web3.eth.Contract(abi, address);
}

export function getEvidenceRegistry(
  web3,
  address = web3Config.contracts?.evidenceRegistry ?? web3Config.auditContractAddress
) {
  return resolveContract(web3, {
    contractName: 'EvidenceRegistry',
    abi: CONTRACT_ABIS.EvidenceRegistry,
    address
  });
}

export function getDonationLedger(
  web3,
  address = web3Config.contracts?.donationLedger
) {
  return resolveContract(web3, {
    contractName: 'DonationLedger',
    abi: CONTRACT_ABIS.DonationLedger,
    address
  });
}

export function getCaseWorkflow(
  web3,
  address = web3Config.contracts?.caseWorkflow
) {
  return resolveContract(web3, {
    contractName: 'CaseWorkflow',
    abi: CONTRACT_ABIS.CaseWorkflow,
    address
  });
}

export function getPeriodAnchor(
  web3,
  address = web3Config.contracts?.periodAnchor
) {
  return resolveContract(web3, {
    contractName: 'PeriodAnchor',
    abi: CONTRACT_ABIS.PeriodAnchor,
    address
  });
}

export function getSignatoryRegistry(
  web3,
  address = web3Config.contracts?.signatoryRegistry
) {
  return resolveContract(web3, {
    contractName: 'SignatoryRegistry',
    abi: CONTRACT_ABIS.SignatoryRegistry,
    address
  });
}

export function getIntegrityMonitor(
  web3,
  address = web3Config.contracts?.integrityMonitor
) {
  return resolveContract(web3, {
    contractName: 'IntegrityMonitor',
    abi: CONTRACT_ABIS.IntegrityMonitor,
    address
  });
}

export function getChainlinkFx(
  web3,
  address = web3Config.contracts?.chainlinkFx
) {
  return resolveContract(web3, {
    contractName: 'ChainlinkFxAndAutomation',
    abi: CONTRACT_ABIS.ChainlinkFxAndAutomation,
    address
  });
}
