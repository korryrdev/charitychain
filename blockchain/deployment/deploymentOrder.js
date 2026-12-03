export const DEPLOYMENT_ORDER = Object.freeze([
  'EvidenceRegistry',
  'SignatoryRegistry',
  'DonationLedger',
  'CaseWorkflow',
  'PeriodAnchor',
  'ChainlinkFxAndAutomation',
  'IntegrityMonitor'
]);

export const EXPECTED_ROLE_BINDINGS = Object.freeze([
  { contract: 'PeriodAnchor', role: 'RELAYER_ROLE', granteeKey: 'ChainlinkFxAndAutomation' },
  { contract: 'IntegrityMonitor', role: 'REQUESTER_ROLE', granteeKey: 'relayer' },
  { contract: 'IntegrityMonitor', role: 'ORACLE_ROLE', granteeKey: 'oracle' }
]);
