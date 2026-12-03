import { createScheduledJob } from './jobFactory.js';
import { createDailyDigestService } from '../modules/auditLogs/dailyDigest.service.js';
import { blockchainOutboxRelayer } from '../integrations/blockchain/outboxRelayer.js';
import { logger as defaultLogger } from '../observability/logger.js';

const ONE_DAY_MS = 24 * 60 * 60_000;
const DEFAULT_INTERVAL_MS = 15 * 60_000;

/**
 * Scheduled job that ensures yesterday's UTC audit digest is queued for anchoring
 * and triggers on-chain IntegrityMonitor verification when blockchain anchoring is enabled.
 */
export const createBlockchainAnchorJob = ({
  anchor,
  digestService = createDailyDigestService(),
  relayer = blockchainOutboxRelayer,
  clock = () => new Date(),
  targetDate = (now) => new Date(now.getTime() - ONE_DAY_MS),
  logger = defaultLogger,
  intervalMs = DEFAULT_INTERVAL_MS
} = {}) =>
  createScheduledJob({
    name: 'blockchain-anchor',
    intervalMs,
    execute: async () => {
      if (typeof anchor === 'function') {
        return anchor();
      }

      const dayDate = targetDate(clock());
      const digest = await digestService.anchorDay(dayDate, 'system-scheduler');
      let integrity = { skipped: true, reason: 'blockchain_disabled' };

      if (relayer.isEnabled()) {
        integrity = await relayer.runIntegrityCheck({
          day: digest.day,
          merkleRoot: digest.merkleRoot
        });
      }

      logger.debug?.(
        { day: digest.day, merkleRoot: digest.merkleRoot, integrity },
        'Daily blockchain anchor job completed'
      );

      return { digest, integrity };
    }
  });
