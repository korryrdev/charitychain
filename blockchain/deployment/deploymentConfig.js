export const DEFAULT_FALLBACK_KES_PER_USD_SCALED = '12950000000'; // 129.50 KES/USD (8 decimals)

export const CONTRACT_NAMES = Object.freeze([
  'CharityChainAccess',
  'EvidenceRegistry',
  'SignatoryRegistry',
  'DonationLedger',
  'CaseWorkflow',
  'PeriodAnchor',
  'ChainlinkFxAndAutomation',
  'IntegrityMonitor'
]);

export const PAUSABLE_CONTRACTS = Object.freeze([
  'EvidenceRegistry',
  'DonationLedger',
  'CaseWorkflow',
  'PeriodAnchor',
  'ChainlinkFxAndAutomation',
  'IntegrityMonitor'
]);

export function networkFolderForChainId(chainId) {
  const numeric = Number(chainId);
  if (numeric === 80002) return 'polygon-amoy';
  if (numeric === 137) return 'polygon-mainnet';
  return 'localhost';
}
