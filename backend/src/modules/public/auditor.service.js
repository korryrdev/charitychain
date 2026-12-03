'use strict';

import { Web3 } from 'web3';
import { prisma } from '@charitychain/database';
import { verifyMerkleProof } from '../../utils/merkle.js';
import { dailyDigestService } from '../auditLogs/dailyDigest.service.js';
import { formatYyyyMmDd } from '../../utils/dates.js';
import { blockchainConfig as defaultBlockchainConfig } from '../../config/blockchain.js';
import { fxFeedService as defaultFxFeed } from '../../integrations/chainlink/fxFeed.service.js';
import {
  getIntegrityMonitor,
  getPeriodAnchor
} from '../../integrations/blockchain/contractRegistry.js';

export function createAuditorService({
  database = prisma,
  digest: _digest = dailyDigestService,
  blockchain = defaultBlockchainConfig,
  fxFeed = defaultFxFeed,
  web3Factory = (rpcUrl) => new Web3(rpcUrl),
  periodAnchorFactory = getPeriodAnchor,
  integrityMonitorFactory = getIntegrityMonitor
} = {}) {
  return {
    async exportAuditStream({ fromDate, toDate, page = 1, pageSize = 100 } = {}) {
      const where = {
        ...(fromDate || toDate
          ? {
              createdAt: {
                ...(fromDate ? { gte: new Date(fromDate) } : {}),
                ...(toDate ? { lte: new Date(toDate) } : {})
              }
            }
          : {})
      };

      const [items, total] = await database.$transaction([
        database.auditEvent.findMany({
          where,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true,
            sequence: true,
            hash: true,
            previousHash: true,
            action: true,
            entityType: true,
            entityId: true,
            createdAt: true
          }
        }),
        database.auditEvent.count({ where })
      ]);

      return {
        items,
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize)
      };
    },

    verifyProof({ leaf, proof, root }) {
      if (!leaf || !proof || !root) {
        return { valid: false, reason: 'leaf, proof, and root are required.' };
      }
      try {
        const valid = verifyMerkleProof(leaf, proof, root);
        return { valid };
      } catch (err) {
        return { valid: false, reason: err.message };
      }
    },

    async checkChainlinkAutomation() {
      const todayYyyyMmDd = formatYyyyMmDd(new Date());
      const anchorEvent = await database.outboxEvent.findFirst({
        where: {
          eventName: 'daily_digest.anchored',
          aggregateId: String(todayYyyyMmDd)
        }
      });

      const needsDailyDigest = !anchorEvent;

      const lots = await database.donationLot.findMany({ where: { currency: 'KES' } });
      const totalInflow = lots.reduce((sum, l) => sum + l.totalAmountMinor, 0n);
      const totalRemaining = lots.reduce((sum, l) => sum + l.remainingAmountMinor, 0n);
      const allocations = await database.lotAllocation.findMany({
        where: { lot: { currency: 'KES' } }
      });
      const totalAllocated = allocations.reduce((sum, a) => sum + a.amountMinor, 0n);
      const poolDrift = totalRemaining !== totalInflow - totalAllocated;

      const upkeepNeeded = needsDailyDigest || poolDrift;
      const performData = needsDailyDigest
        ? '0x01' + Buffer.from(String(todayYyyyMmDd)).toString('hex')
        : poolDrift
        ? '0x02'
        : '0x00';

      return {
        upkeepNeeded,
        performData,
        details: {
          today: todayYyyyMmDd,
          needsDailyDigest,
          poolDrift
        }
      };
    },

    async getBlockchainStatus() {
      const now = new Date();
      const today = Number(formatYyyyMmDd(now));
      const yesterday = Number(formatYyyyMmDd(new Date(now.getTime() - 24 * 60 * 60_000)));
      const fx = await fxFeed.listQuotes();

      const base = {
        enabled: Boolean(blockchain?.enabled),
        network: blockchain?.network ?? 'localhost',
        contracts: blockchain?.contracts ?? {},
        fx,
        onChain: {
          reachable: false,
          today,
          yesterday,
          todayAnchored: false,
          yesterdayAnchored: false,
          yesterdayAlertRaised: false,
          yesterdayOnChainRoot: null
        }
      };

      if (!blockchain?.enabled || !blockchain?.rpcUrl) {
        return base;
      }

      try {
        const web3 = web3Factory(blockchain.rpcUrl);
        const periodAnchorAddr = blockchain.contracts?.periodAnchor;
        const integrityMonitorAddr = blockchain.contracts?.integrityMonitor;

        let todayAnchored = false;
        let yesterdayAnchored = false;
        let yesterdayOnChainRoot = null;
        let yesterdayAlertRaised = false;

        if (periodAnchorAddr) {
          const periodAnchor = periodAnchorFactory(web3, periodAnchorAddr);
          [todayAnchored, yesterdayAnchored] = await Promise.all([
            Boolean(await periodAnchor.methods.isDayAnchored(today).call()),
            Boolean(await periodAnchor.methods.isDayAnchored(yesterday).call())
          ]);
          if (yesterdayAnchored && periodAnchor.methods.dailyRoot) {
            yesterdayOnChainRoot = await periodAnchor.methods.dailyRoot(yesterday).call();
          }
        }

        if (integrityMonitorAddr) {
          const monitor = integrityMonitorFactory(web3, integrityMonitorAddr);
          yesterdayAlertRaised = Boolean(
            await monitor.methods.dailyAlertRaised(yesterday).call()
          );
        }

        return {
          ...base,
          onChain: {
            reachable: true,
            today,
            yesterday,
            todayAnchored,
            yesterdayAnchored,
            yesterdayAlertRaised,
            yesterdayOnChainRoot
          }
        };
      } catch (err) {
        return {
          ...base,
          onChain: {
            ...base.onChain,
            error: err?.message || 'Unable to query EVM node.'
          }
        };
      }
    }
  };
}

export const auditorService = createAuditorService();

