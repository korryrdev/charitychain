'use strict';

import {
  createPublicClient,
  createWalletClient,
  http,
  isAddress,
  isHex,
  keccak256,
  parseEventLogs,
  stringToBytes
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { web3Config } from './web3.config.js';
import { BlockchainError } from './blockchain.errors.js';

export function hashKeccak256(value) {
  if (typeof value === 'string' && isHex(value, { strict: true })) {
    return keccak256(value);
  }
  return keccak256(stringToBytes(String(value ?? '')));
}

function normalizePrivateKey(privateKey) {
  const trimmed = String(privateKey ?? '').trim();
  return trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
}

function coerceAbiValue(param, value) {
  if (value === null || value === undefined || !param?.type) return value;
  const type = param.type;
  if (type.endsWith('[]') && Array.isArray(value)) {
    const inner = { ...param, type: type.slice(0, -2) };
    return value.map((item) => coerceAbiValue(inner, item));
  }
  if (type === 'tuple' && Array.isArray(param.components) && typeof value === 'object' && !Array.isArray(value)) {
    const out = {};
    for (const comp of param.components) {
      out[comp.name] = coerceAbiValue(comp, value[comp.name]);
    }
    return out;
  }
  if ((type.startsWith('uint') || type.startsWith('int')) && typeof value === 'string') {
    return BigInt(value);
  }
  return value;
}

function coerceArgs(abiItem, args) {
  if (!abiItem?.inputs?.length) return args;
  return args.map((arg, index) => coerceAbiValue(abiItem.inputs[index], arg));
}

function attachNamedOutputs(abiItem, result) {
  if (!abiItem?.outputs || abiItem.outputs.length <= 1 || !Array.isArray(result)) {
    return result;
  }
  const copy = [...result];
  abiItem.outputs.forEach((output, index) => {
    if (output?.name) {
      copy[output.name] = result[index];
    }
  });
  return copy;
}

function buildDecodedEvents(abi, logs = []) {
  const events = {};
  try {
    const decoded = parseEventLogs({ abi, logs, strict: false });
    for (const log of decoded) {
      if (!log?.eventName) continue;
      const entry = {
        event: log.eventName,
        returnValues: log.args ?? {},
        transactionHash: log.transactionHash,
        blockNumber: log.blockNumber
      };
      if (!events[log.eventName]) {
        events[log.eventName] = entry;
      } else if (Array.isArray(events[log.eventName])) {
        events[log.eventName].push(entry);
      } else {
        events[log.eventName] = [events[log.eventName], entry];
      }
    }
  } catch {
    // Non-matching logs are safe to ignore.
  }
  return events;
}

export function createRpcClient(rpcUrl) {
  const transport = rpcUrl ? http(rpcUrl) : null;
  const publicClient = transport ? createPublicClient({ transport }) : null;
  const walletAccounts = new Map();

  function requirePublicClient() {
    if (!publicClient) {
      throw new BlockchainError('Blockchain RPC URL is not configured.', { retryable: false });
    }
    return publicClient;
  }

  class ViemContract {
    constructor(abi, address) {
      this.abi = abi;
      this.options = { address };
      this.methods = {};

      const functions = (abi || []).filter((item) => item?.type === 'function' && item.name);
      for (const fn of functions) {
        const fnName = fn.name;
        this.methods[fnName] = (...rawArgs) => {
          const args = coerceArgs(fn, rawArgs);
          return {
            call: async () => {
              const client = requirePublicClient();
              const res = await client.readContract({
                address,
                abi,
                functionName: fnName,
                args
              });
              return attachNamedOutputs(fn, res);
            },
            send: async ({ from } = {}) => {
              const client = requirePublicClient();
              const fromKey = from ? String(from).toLowerCase() : null;
              const account = fromKey
                ? walletAccounts.get(fromKey)
                : walletAccounts.values().next().value;
              if (!account) {
                throw new BlockchainError(
                  `No local signer registered for address "${from ?? 'default'}".`,
                  { retryable: false }
                );
              }
              const walletClient = createWalletClient({
                account,
                transport
              });
              const hash = await walletClient.writeContract({
                address,
                abi,
                functionName: fnName,
                args,
                account,
                chain: null
              });
              const receipt = await client.waitForTransactionReceipt({ hash });
              return {
                ...receipt,
                transactionHash: receipt.transactionHash,
                blockNumber: receipt.blockNumber,
                status: receipt.status === 'success' ? 1n : 0n,
                events: buildDecodedEvents(abi, receipt.logs)
              };
            }
          };
        };
      }
    }

    async getPastEvents(eventName, { fromBlock = 0, toBlock = 'latest', filter } = {}) {
      const client = requirePublicClient();
      const logs = await client.getContractEvents({
        address: this.options.address,
        abi: this.abi,
        eventName,
        fromBlock: fromBlock === 'latest' ? 'latest' : BigInt(fromBlock),
        toBlock: toBlock === 'latest' ? 'latest' : BigInt(toBlock)
      });
      const mapped = logs.map((log) => ({
        event: log.eventName,
        returnValues: log.args ?? {},
        transactionHash: log.transactionHash,
        blockNumber: log.blockNumber
      }));
      if (filter?.transactionHash) {
        const target = String(filter.transactionHash).toLowerCase();
        return mapped.filter((item) => String(item.transactionHash || '').toLowerCase() === target);
      }
      return mapped;
    }
  }

  return {
    publicClient,
    utils: {
      isAddress: (value) => typeof value === 'string' && isAddress(value),
      keccak256: hashKeccak256
    },
    eth: {
      Contract: ViemContract,
      getBlockNumber: async () => requirePublicClient().getBlockNumber(),
      getTransactionReceipt: async (transactionHash) => {
        try {
          const receipt = await requirePublicClient().getTransactionReceipt({
            hash: transactionHash
          });
          return {
            ...receipt,
            status: receipt.status === 'success' ? 1n : 0n
          };
        } catch (error) {
          if (error?.name === 'TransactionReceiptNotFoundError') {
            return null;
          }
          throw error;
        }
      },
      accounts: {
        privateKeyToAccount: (privateKey) => privateKeyToAccount(normalizePrivateKey(privateKey)),
        wallet: {
          add: (account) => {
            if (account?.address) {
              walletAccounts.set(account.address.toLowerCase(), account);
            }
            return account;
          }
        }
      }
    }
  };
}

export function createWeb3Client(config = web3Config) {
  if (!config.enabled || !config.rpcUrl) {
    throw new BlockchainError('Blockchain anchoring is disabled or unconfigured.', {
      retryable: false
    });
  }
  return createRpcClient(config.rpcUrl);
}
