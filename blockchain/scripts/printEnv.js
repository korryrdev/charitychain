import path from 'node:path';
import { readAddressBook } from '../deployment/addressBook.js';

export async function formatEnvSnippet(folderOrChainId = 'localhost') {
  const addresses = await readAddressBook(folderOrChainId);
  const chainId = addresses.chainId ?? 31337;
  const entries = [
    `BLOCKCHAIN_NETWORK=${chainId === 80002 ? 'polygon_amoy' : chainId === 137 ? 'polygon' : 'localhost'}`,
    `EVIDENCE_REGISTRY_ADDRESS=${addresses.EvidenceRegistry || ''}`,
    `DONATION_LEDGER_ADDRESS=${addresses.DonationLedger || ''}`,
    `CASE_WORKFLOW_ADDRESS=${addresses.CaseWorkflow || ''}`,
    `PERIOD_ANCHOR_ADDRESS=${addresses.PeriodAnchor || ''}`,
    `SIGNATORY_REGISTRY_ADDRESS=${addresses.SignatoryRegistry || ''}`,
    `INTEGRITY_MONITOR_ADDRESS=${addresses.IntegrityMonitor || ''}`,
    `CHAINLINK_FX_CONTRACT_ADDRESS=${addresses.ChainlinkFxAndAutomation || ''}`,
    `SIGNATORY_WALLET_ADDRESSES=${Array.isArray(addresses.signatories) ? addresses.signatories.join(',') : ''}`,
    `VITE_CHAIN_ID=${chainId}`,
    `VITE_EVIDENCE_REGISTRY_ADDRESS=${addresses.EvidenceRegistry || ''}`,
    `VITE_DONATION_LEDGER_ADDRESS=${addresses.DonationLedger || ''}`,
    `VITE_CASE_WORKFLOW_ADDRESS=${addresses.CaseWorkflow || ''}`,
    `VITE_PERIOD_ANCHOR_ADDRESS=${addresses.PeriodAnchor || ''}`,
    `VITE_SIGNATORY_REGISTRY_ADDRESS=${addresses.SignatoryRegistry || ''}`,
    `VITE_INTEGRITY_MONITOR_ADDRESS=${addresses.IntegrityMonitor || ''}`
  ];
  return entries.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const target = process.argv[2] || 'localhost';
  const output = await formatEnvSnippet(target);
  console.log(output);
}
