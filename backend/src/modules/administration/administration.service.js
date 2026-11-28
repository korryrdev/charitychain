import { databaseHealth } from '@charitychain/database';
import { integrationsConfig } from '../../config/integrations.js';
import { administrationRepository } from './administration.repository.js';

export function createAdministrationService(
  repository = administrationRepository,
  config = integrationsConfig,
  checkDb = databaseHealth
) {
  return {
    overview: () => repository.overview(),
    async integrationsHealth() {
      let dbOk = false;
      try {
        await checkDb();
        dbOk = true;
      } catch {
        dbOk = false;
      }
      return {
        status: dbOk ? 'ok' : 'degraded',
        service: 'charitychain-api',
        checkedAt: new Date().toISOString(),
        dependencies: {
          database: { status: dbOk ? 'ok' : 'unavailable', label: 'PostgreSQL Ledger' },
          ipfs: { status: config.ipfs.enabled ? 'enabled' : 'disabled', label: 'IPFS Pinning' },
          mpesa: {
            status: config.mpesa.enabled ? 'enabled' : 'disabled',
            mode: config.mpesa.environment ?? 'sandbox',
            label: 'M-Pesa (Daraja)',
          },
          bank: {
            status: config.bank.enabled ? 'enabled' : 'disabled',
            mode: config.bank.provider ?? 'sandbox',
            label: 'Bank Channels',
          },
          sms: {
            status: config.sms.enabled ? 'enabled' : 'disabled',
            mode: config.sms.provider ?? 'sandbox',
            label: 'SMS Gateway',
          },
          chainlink: {
            status: config.chainlink.enabled ? 'enabled' : 'disabled',
            label: 'Blockchain Anchor',
          },
        },
      };
    },
  };
}
export const administrationService = createAdministrationService();
