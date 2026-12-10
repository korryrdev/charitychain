'use strict';

import { blockchainConfig as defaultBlockchainConfig } from '../../config/blockchain.js';
import { getChainlinkFx } from '../blockchain/contractRegistry.js';
import { createRpcClient } from '../blockchain/web3.client.js';

export const SUPPORTED_DONOR_CURRENCIES = Object.freeze(['KES', 'USD', 'EUR', 'GBP']);

const DEFAULT_USD_KES_RATE = 129.5;
const USD_CROSS_MULTIPLIERS = Object.freeze({
  KES: null,
  USD: 1,
  EUR: 1.08,
  GBP: 1.27,
  USDC: 1,
  USDT: 1
});

/**
 * Queries live USD/KES FX rates from ChainlinkFxAndAutomation on-chain when enabled,
 * falling back cleanly to the configured deterministic rate when running offline.
 */
export function createFxFeedService({
  blockchainConfig = defaultBlockchainConfig,
  web3Factory = (rpcUrl) => createRpcClient(rpcUrl),
  contractFactory = (web3, address) => getChainlinkFx(web3, address),
  defaultUsdKesRate = DEFAULT_USD_KES_RATE,
  cacheTtlMs = 60_000,
  now = () => Date.now()
} = {}) {
  let cachedRate = null;

  async function resolveUsdKesRate() {
    const currentMs = now();
    if (cachedRate && currentMs - cachedRate.fetchedAtMs < cacheTtlMs) {
      return cachedRate;
    }

    const contractAddress = blockchainConfig?.contracts?.chainlinkFx ?? null;
    if (blockchainConfig?.enabled && blockchainConfig?.rpcUrl && contractAddress) {
      try {
        const web3 = web3Factory(blockchainConfig.rpcUrl);
        const contract = contractFactory(web3, contractAddress);
        const res = await contract.methods.latestUsdKesRate().call();
        const rateScaled = BigInt(res.rateScaled ?? res[0] ?? 0);
        const decimals = Number(res.decimals ?? res[1] ?? 8);
        const usingFallback = Boolean(res.usingFallback ?? res[2] ?? false);

        if (rateScaled > 0n) {
          const usdPerKes = Number(rateScaled) / 10 ** decimals;
          cachedRate = {
            usdKesRate: Number(usdPerKes.toFixed(4)),
            decimals,
            source: usingFallback ? 'CHAINLINK_CONTRACT_FALLBACK' : 'CHAINLINK_FEED',
            contractAddress,
            fetchedAtMs: currentMs
          };
          return cachedRate;
        }
      } catch {
        // Fall back safely so global donor checkout stays available if RPC is temporarily unreachable.
      }
    }

    cachedRate = {
      usdKesRate: defaultUsdKesRate,
      decimals: 8,
      source: 'OFFLINE_FALLBACK',
      contractAddress,
      fetchedAtMs: currentMs
    };
    return cachedRate;
  }

  async function quoteCurrency({ amount = 1, currency = 'KES' } = {}) {
    const normalized = String(currency || 'KES').trim().toUpperCase();
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount < 0) {
      throw new RangeError('Amount must be a non-negative finite number.');
    }

    if (normalized === 'KES') {
      const kesAmount = Number(numericAmount.toFixed(2));
      return {
        currency: 'KES',
        amount: numericAmount,
        kesPerUnit: 1,
        kesAmount,
        kesAmountMinor: String(Math.round(kesAmount * 100)),
        source: 'BASE_KES',
        contractAddress: blockchainConfig?.contracts?.chainlinkFx ?? null,
        quotedAt: new Date(now()).toISOString()
      };
    }

    const usdMultiplier = USD_CROSS_MULTIPLIERS[normalized];
    if (!usdMultiplier) {
      throw new RangeError(`Unsupported donor currency: ${normalized}`);
    }

    const { usdKesRate, source, contractAddress } = await resolveUsdKesRate();
    const kesPerUnit = Number((usdKesRate * usdMultiplier).toFixed(4));
    const kesAmount = Number((numericAmount * kesPerUnit).toFixed(2));

    return {
      currency: normalized,
      amount: numericAmount,
      kesPerUnit,
      kesAmount,
      kesAmountMinor: String(Math.round(kesAmount * 100)),
      source,
      contractAddress,
      quotedAt: new Date(now()).toISOString()
    };
  }

  async function listQuotes() {
    const { usdKesRate, source, contractAddress } = await resolveUsdKesRate();
    return {
      baseCurrency: 'KES',
      source,
      contractAddress,
      quotedAt: new Date(now()).toISOString(),
      rates: {
        KES: 1,
        USD: usdKesRate,
        EUR: Number((usdKesRate * USD_CROSS_MULTIPLIERS.EUR).toFixed(4)),
        GBP: Number((usdKesRate * USD_CROSS_MULTIPLIERS.GBP).toFixed(4))
      }
    };
  }

  return Object.freeze({
    quoteCurrency,
    listQuotes,
    resetCache: () => {
      cachedRate = null;
    }
  });
}

export const fxFeedService = createFxFeedService();
