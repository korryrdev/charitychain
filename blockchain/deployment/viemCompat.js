import {
  createPublicClient,
  createWalletClient,
  custom,
  isAddress,
  isHex,
  keccak256,
  parseEther,
  parseEventLogs,
  stringToBytes,
  stringToHex
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

function hashKeccak256(value) {
  if (typeof value === 'string' && isHex(value, { strict: true })) {
    return keccak256(value);
  }
  return keccak256(stringToBytes(String(value ?? '')));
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

function coerceArgs(abiItem, args = []) {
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

function decodeEvents(abi, logs = []) {
  const events = {};
  try {
    const parsed = parseEventLogs({ abi, logs, strict: false });
    for (const log of parsed) {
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
    // Ignore non-matching logs
  }
  return events;
}

export function createProviderClient(provider) {
  const transport = custom(provider);
  const publicClient = createPublicClient({ transport });
  const walletClient = createWalletClient({ transport });

  class ViemContract {
    constructor(abi, address = null) {
      this.abi = abi;
      this.options = { address };
      this.methods = {};
      if (address) {
        this._bindMethods(address);
      }
    }

    _bindMethods(address) {
      const functions = (this.abi || []).filter((item) => item?.type === 'function' && item.name);
      for (const fn of functions) {
        const fnName = fn.name;
        this.methods[fnName] = (...rawArgs) => {
          const args = coerceArgs(fn, rawArgs);
          return {
            call: async () => {
              const res = await publicClient.readContract({
                address,
                abi: this.abi,
                functionName: fnName,
                args
              });
              return attachNamedOutputs(fn, res);
            },
            send: async ({ from, gas } = {}) => {
              const hash = await walletClient.writeContract({
                address,
                abi: this.abi,
                functionName: fnName,
                args,
                account: from,
                gas: gas !== undefined ? BigInt(gas) : undefined,
                chain: null
              });
              const receipt = await publicClient.waitForTransactionReceipt({ hash });
              return {
                ...receipt,
                transactionHash: receipt.transactionHash,
                blockNumber: receipt.blockNumber,
                status: receipt.status === 'success' ? 1n : 0n,
                events: decodeEvents(this.abi, receipt.logs)
              };
            }
          };
        };
      }
    }

    deploy({ data, arguments: rawArgs = [] }) {
      const ctor = (this.abi || []).find((item) => item?.type === 'constructor');
      const args = coerceArgs(ctor, rawArgs);
      const bytecode = data.startsWith('0x') ? data : `0x${data}`;
      return {
        send: async ({ from, gas } = {}) => {
          const hash = await walletClient.deployContract({
            abi: this.abi,
            bytecode,
            args,
            account: from,
            gas: gas !== undefined ? BigInt(gas) : undefined,
            chain: null
          });
          const receipt = await publicClient.waitForTransactionReceipt({ hash });
          return new ViemContract(this.abi, receipt.contractAddress);
        }
      };
    }
  }

  return {
    publicClient,
    walletClient,
    utils: {
      isAddress: (value) => typeof value === 'string' && isAddress(value),
      keccak256: hashKeccak256,
      utf8ToHex: (value) => stringToHex(String(value ?? '')),
      toWei: (value) => parseEther(String(value)).toString()
    },
    eth: {
      Contract: ViemContract,
      getAccounts: async () => walletClient.getAddresses(),
      getChainId: async () => publicClient.getChainId(),
      getCode: async (address) => (await publicClient.getCode({ address })) ?? '0x',
      getBlock: async (blockTag = 'latest') =>
        publicClient.getBlock(typeof blockTag === 'string' ? { blockTag } : { blockNumber: BigInt(blockTag) }),
      sendTransaction: async ({ from, to, value, gas, data } = {}) => {
        const hash = await walletClient.sendTransaction({
          account: from,
          to,
          value: value !== undefined ? BigInt(value) : undefined,
          gas: gas !== undefined ? BigInt(gas) : undefined,
          data,
          chain: null
        });
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (receipt.status !== 'success') {
          throw new Error(`Transaction reverted: ${hash}`);
        }
        return receipt;
      },
      accounts: {
        create: () => {
          const privateKey = generatePrivateKey();
          const account = privateKeyToAccount(privateKey);
          return { address: account.address, privateKey };
        }
      }
    }
  };
}
