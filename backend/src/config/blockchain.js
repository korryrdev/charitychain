import fs from 'node:fs';
import path from 'node:path';
import { deepFreeze, env } from './environment.js';

const DEPLOYMENT_FOLDERS = Object.freeze({
  localhost: 'localhost',
  polygon_amoy: 'polygon-amoy',
  polygon: 'polygon-mainnet'
});

function loadDeploymentAddressBook(network) {
  const folder = DEPLOYMENT_FOLDERS[network] ?? 'localhost';
  const filePath = path.resolve(
    import.meta.dirname,
    `../../../blockchain/deployments/${folder}/addresses.json`
  );
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function createBlockchainConfig(environment = env) {
  const deployed = loadDeploymentAddressBook(environment.BLOCKCHAIN_NETWORK);
  const evidenceRegistryAddress =
    environment.EVIDENCE_REGISTRY_ADDRESS ??
    environment.BLOCKCHAIN_AUDIT_CONTRACT_ADDRESS ??
    deployed.EvidenceRegistry ??
    null;
  const rawWallets = [
    ...(environment.SIGNATORY_WALLET_ADDRESSES
      ? environment.SIGNATORY_WALLET_ADDRESSES.split(',')
      : []),
    ...(Array.isArray(deployed.signatories) ? deployed.signatories : [])
  ]
    .map((addr) => String(addr || '').trim().toLowerCase())
    .filter((addr) => /^0x[0-9a-f]{40}$/.test(addr));

  return deepFreeze({
    enabled: environment.FEATURE_BLOCKCHAIN_ANCHORING_ENABLED,
    network: environment.BLOCKCHAIN_NETWORK,
    rpcUrl: environment.POLYGON_RPC_URL ?? null,
    servicePrivateKey: environment.BLOCKCHAIN_SERVICE_PRIVATE_KEY ?? null,
    auditContractAddress: evidenceRegistryAddress,
    signatoryWallets: [...new Set(rawWallets)],
    contracts: {
      evidenceRegistry: evidenceRegistryAddress,
      donationLedger: environment.DONATION_LEDGER_ADDRESS ?? deployed.DonationLedger ?? null,
      caseWorkflow: environment.CASE_WORKFLOW_ADDRESS ?? deployed.CaseWorkflow ?? null,
      periodAnchor: environment.PERIOD_ANCHOR_ADDRESS ?? deployed.PeriodAnchor ?? null,
      signatoryRegistry:
        environment.SIGNATORY_REGISTRY_ADDRESS ?? deployed.SignatoryRegistry ?? null,
      integrityMonitor: environment.INTEGRITY_MONITOR_ADDRESS ?? deployed.IntegrityMonitor ?? null,
      chainlinkFx:
        environment.CHAINLINK_FX_CONTRACT_ADDRESS ?? deployed.ChainlinkFxAndAutomation ?? null
    },
    confirmations: environment.BLOCKCHAIN_CONFIRMATIONS
  });
}

export const blockchainConfig = createBlockchainConfig();
