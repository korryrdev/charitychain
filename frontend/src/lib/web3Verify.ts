import {
  createPublicClient,
  http,
  keccak256,
  stringToBytes,
  type Abi,
  type Address,
  type PublicClient,
} from 'viem';
import donationLedgerArtifact from '@charitychain/shared/abis/DonationLedger.json';
import periodAnchorArtifact from '@charitychain/shared/abis/PeriodAnchor.json';
import evidenceRegistryArtifact from '@charitychain/shared/abis/EvidenceRegistry.json';
import signatoryRegistryArtifact from '@charitychain/shared/abis/SignatoryRegistry.json';
import integrityMonitorArtifact from '@charitychain/shared/abis/IntegrityMonitor.json';

export type OnChainVerifyStatus =
  | 'VERIFIED'
  | 'MISMATCH'
  | 'NOT_ANCHORED'
  | 'NOT_CONFIGURED'
  | 'RPC_ERROR';

export interface OnChainVerifyResult {
  status: OnChainVerifyStatus;
  message: string;
  contractAddress?: string;
  rpcUrl?: string;
  onChainHash?: string;
  recordedAt?: string;
  latestVersion?: number;
}

const ZERO_BYTES32 = `0x${'00'.repeat(32)}`;
const ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

function extractAbi(artifact: { abi?: unknown[] } | unknown[]): Abi {
  return (Array.isArray(artifact) ? artifact : artifact.abi || []) as Abi;
}

function getRpcUrl(overrideRpcUrl?: string): string {
  return (overrideRpcUrl ?? import.meta.env?.VITE_RPC_URL ?? '').trim();
}

export function resolveBrowserRpcUrl(network?: string | null): string {
  const configured = (import.meta.env?.VITE_RPC_URL ?? '').trim();
  if (configured) return configured;
  if (
    typeof window !== 'undefined' &&
    window.location?.origin &&
    (!network || network === 'localhost')
  ) {
    return `${window.location.origin}/rpc`;
  }
  return '';
}

function isValidContract(address?: string): address is Address {
  return Boolean(address && ADDRESS_REGEX.test(address.trim()) && !/^0x0+$/.test(address.trim()));
}

export type ReadOnlyChainClient = Pick<PublicClient, 'readContract'>;

export function createReadOnlyClient(rpcUrl: string): ReadOnlyChainClient {
  return createPublicClient({
    transport: http(rpcUrl),
  });
}

export function computeDonationId(lotId: string): `0x${string}` {
  return keccak256(stringToBytes(`malkia:v1:donation:${lotId.trim().toLowerCase()}`));
}

export interface Web3VerifyOptions {
  rpcUrl?: string;
  contractAddress?: string;
  clientFactory?: (rpcUrl: string) => ReadOnlyChainClient;
}

export async function verifyDonationOnChain(
  { lotId, recordHash }: { lotId?: string; recordHash?: string },
  options: Web3VerifyOptions = {}
): Promise<OnChainVerifyResult> {
  const rpcUrl = getRpcUrl(options.rpcUrl);
  const contractAddress = (
    options.contractAddress ??
    import.meta.env?.VITE_DONATION_LEDGER_ADDRESS ??
    ''
  ).trim();

  if (!rpcUrl || !isValidContract(contractAddress)) {
    return {
      status: 'NOT_CONFIGURED',
      message: 'On-chain RPC URL or DonationLedger contract address is not configured in this environment.',
    };
  }
  if (!lotId) {
    return {
      status: 'RPC_ERROR',
      message: 'Donation lot identifier is missing for on-chain lookup.',
      contractAddress,
      rpcUrl,
    };
  }

  try {
    const client = (options.clientFactory ?? createReadOnlyClient)(rpcUrl);
    const abi = extractAbi(donationLedgerArtifact);
    const donationId = computeDonationId(lotId);
    const recorded = Boolean(
      await client.readContract({
        address: contractAddress,
        abi,
        functionName: 'isRecorded',
        args: [donationId],
      })
    );

    if (!recorded) {
      return {
        status: 'NOT_ANCHORED',
        message: 'This donation lot has not been anchored on DonationLedger yet.',
        contractAddress,
        rpcUrl,
      };
    }

    const [onChainHashRaw, recordedAtRaw] = await Promise.all([
      client.readContract({
        address: contractAddress,
        abi,
        functionName: 'recordHashOf',
        args: [donationId],
      }),
      client.readContract({
        address: contractAddress,
        abi,
        functionName: 'recordedAtOf',
        args: [donationId],
      }),
    ]);
    const onChainHash = String(onChainHashRaw || '');
    const recordedAtSec = Number(recordedAtRaw || 0);
    const recordedAt = recordedAtSec > 0 ? new Date(recordedAtSec * 1000).toISOString() : undefined;

    if (!recordHash || onChainHash.toLowerCase() === recordHash.trim().toLowerCase()) {
      return {
        status: 'VERIFIED',
        message: recordHash
          ? 'Verified on DonationLedger: on-chain recordHash matches the database proof.'
          : `Verified on DonationLedger: lot recorded on-chain (hash ${onChainHash.slice(0, 12)}…).`,
        contractAddress,
        rpcUrl,
        onChainHash,
        recordedAt,
      };
    }

    return {
      status: 'MISMATCH',
      message: 'On-chain DonationLedger recordHash does not match the database recordHash.',
      contractAddress,
      rpcUrl,
      onChainHash,
      recordedAt,
    };
  } catch (error) {
    return {
      status: 'RPC_ERROR',
      message: error instanceof Error ? error.message : 'Unable to query DonationLedger RPC.',
      contractAddress,
      rpcUrl,
    };
  }
}

export async function verifyReportOnChain(
  {
    year,
    quarter,
    version,
    reportHash,
  }: { year: number; quarter: number; version: number; reportHash: string },
  options: Web3VerifyOptions = {}
): Promise<OnChainVerifyResult> {
  const rpcUrl = getRpcUrl(options.rpcUrl);
  const contractAddress = (
    options.contractAddress ??
    import.meta.env?.VITE_PERIOD_ANCHOR_ADDRESS ??
    ''
  ).trim();

  if (!rpcUrl || !isValidContract(contractAddress)) {
    return {
      status: 'NOT_CONFIGURED',
      message: 'On-chain RPC URL or PeriodAnchor contract address is not configured in this environment.',
    };
  }

  try {
    const client = (options.clientFactory ?? createReadOnlyClient)(rpcUrl);
    const abi = extractAbi(periodAnchorArtifact);
    const [onChainHashRaw, latestVerRaw] = await Promise.all([
      client.readContract({
        address: contractAddress,
        abi,
        functionName: 'reportHash',
        args: [year, quarter, version],
      }),
      client.readContract({
        address: contractAddress,
        abi,
        functionName: 'latestReportVersion',
        args: [year, quarter],
      }),
    ]);
    const onChainHash = String(onChainHashRaw || ZERO_BYTES32);
    const latestVersion = Number(latestVerRaw || 0);

    if (onChainHash.toLowerCase() === ZERO_BYTES32) {
      return {
        status: 'NOT_ANCHORED',
        message: `Q${quarter} ${year} v${version} is not anchored on PeriodAnchor yet.`,
        contractAddress,
        rpcUrl,
        onChainHash,
        latestVersion,
      };
    }

    if (onChainHash.toLowerCase() === reportHash.trim().toLowerCase()) {
      return {
        status: 'VERIFIED',
        message: `Verified on PeriodAnchor: Q${quarter} ${year} v${version} reportHash matches on-chain storage.`,
        contractAddress,
        rpcUrl,
        onChainHash,
        latestVersion,
      };
    }

    return {
      status: 'MISMATCH',
      message: 'On-chain PeriodAnchor reportHash does not match this report.',
      contractAddress,
      rpcUrl,
      onChainHash,
      latestVersion,
    };
  } catch (error) {
    return {
      status: 'RPC_ERROR',
      message: error instanceof Error ? error.message : 'Unable to query PeriodAnchor RPC.',
      contractAddress,
      rpcUrl,
    };
  }
}

export async function verifyEvidenceCommitmentOnChain(
  { commitment }: { commitment: string },
  options: Web3VerifyOptions = {}
): Promise<OnChainVerifyResult> {
  const rpcUrl = getRpcUrl(options.rpcUrl);
  const contractAddress = (
    options.contractAddress ??
    import.meta.env?.VITE_EVIDENCE_REGISTRY_ADDRESS ??
    ''
  ).trim();

  if (!rpcUrl || !isValidContract(contractAddress)) {
    return {
      status: 'NOT_CONFIGURED',
      message: 'On-chain RPC URL or EvidenceRegistry contract address is not configured in this environment.',
    };
  }
  if (!/^0x[a-fA-F0-9]{64}$/.test(commitment.trim())) {
    return {
      status: 'RPC_ERROR',
      message: 'Enter a valid 32-byte commitment hash (0x followed by 64 hex characters).',
      contractAddress,
      rpcUrl,
    };
  }

  try {
    const client = (options.clientFactory ?? createReadOnlyClient)(rpcUrl);
    const abi = extractAbi(evidenceRegistryArtifact);
    const anchored = Boolean(
      await client.readContract({
        address: contractAddress,
        abi,
        functionName: 'isAnchored',
        args: [commitment.trim()],
      })
    );
    if (!anchored) {
      return {
        status: 'NOT_ANCHORED',
        message: 'Commitment hash is not anchored on EvidenceRegistry.',
        contractAddress,
        rpcUrl,
      };
    }
    return {
      status: 'VERIFIED',
      message: 'Verified on EvidenceRegistry: commitment exists in immutable contract storage.',
      contractAddress,
      rpcUrl,
      onChainHash: commitment.trim(),
    };
  } catch (error) {
    return {
      status: 'RPC_ERROR',
      message: error instanceof Error ? error.message : 'Unable to query EvidenceRegistry RPC.',
      contractAddress,
      rpcUrl,
    };
  }
}

export async function fetchRegisteredSignatories(
  options: Web3VerifyOptions = {}
): Promise<{ configured: boolean; signatories: string[]; error?: string }> {
  const rpcUrl = getRpcUrl(options.rpcUrl);
  const contractAddress = (
    options.contractAddress ??
    import.meta.env?.VITE_SIGNATORY_REGISTRY_ADDRESS ??
    ''
  ).trim();

  if (!rpcUrl || !isValidContract(contractAddress)) {
    return { configured: false, signatories: [] };
  }

  try {
    const client = (options.clientFactory ?? createReadOnlyClient)(rpcUrl);
    const abi = extractAbi(signatoryRegistryArtifact);
    const signatories =
      ((await client.readContract({
        address: contractAddress,
        abi,
        functionName: 'getSignatories',
      })) as string[]) || [];
    return { configured: true, signatories };
  } catch (error) {
    return {
      configured: true,
      signatories: [],
      error: error instanceof Error ? error.message : 'Unable to query SignatoryRegistry.',
    };
  }
}

export async function verifyDailyDigestAndIntegrityOnChain(
  { day, expectedRoot }: { day: number; expectedRoot?: string },
  options: Web3VerifyOptions & { integrityMonitorAddress?: string } = {}
): Promise<OnChainVerifyResult & { alertRaised?: boolean }> {
  const rpcUrl = getRpcUrl(options.rpcUrl);
  const periodAnchorAddress = (
    options.contractAddress ??
    import.meta.env?.VITE_PERIOD_ANCHOR_ADDRESS ??
    ''
  ).trim();
  const integrityMonitorAddress = (
    options.integrityMonitorAddress ??
    import.meta.env?.VITE_INTEGRITY_MONITOR_ADDRESS ??
    ''
  ).trim();

  if (!rpcUrl || !isValidContract(periodAnchorAddress)) {
    return {
      status: 'NOT_CONFIGURED',
      message: 'On-chain RPC URL or PeriodAnchor contract address is not configured.',
    };
  }

  try {
    const client = (options.clientFactory ?? createReadOnlyClient)(rpcUrl);
    const periodAbi = extractAbi(periodAnchorArtifact);
    const anchored = Boolean(
      await client.readContract({
        address: periodAnchorAddress,
        abi: periodAbi,
        functionName: 'isDayAnchored',
        args: [day],
      })
    );
    if (!anchored) {
      return {
        status: 'NOT_ANCHORED',
        message: `Daily Merkle root for ${day} is not anchored on PeriodAnchor yet.`,
        contractAddress: periodAnchorAddress,
        rpcUrl,
      };
    }

    const onChainRoot = String(
      await client.readContract({
        address: periodAnchorAddress,
        abi: periodAbi,
        functionName: 'dailyRoot',
        args: [day],
      })
    );
    let alertRaised = false;
    if (isValidContract(integrityMonitorAddress)) {
      const monitorAbi = extractAbi(integrityMonitorArtifact);
      alertRaised = Boolean(
        await client.readContract({
          address: integrityMonitorAddress,
          abi: monitorAbi,
          functionName: 'dailyAlertRaised',
          args: [day],
        })
      );
    }

    const matches =
      !expectedRoot || onChainRoot.toLowerCase() === expectedRoot.trim().toLowerCase();

    return {
      status: !alertRaised && matches ? 'VERIFIED' : 'MISMATCH',
      message: alertRaised
        ? `IntegrityMonitor raised an on-chain IntegrityAlert for day ${day}.`
        : matches
          ? `Verified daily Merkle root on PeriodAnchor for ${day} with zero IntegrityMonitor alerts.`
          : `On-chain root (${onChainRoot}) differs from expected root (${expectedRoot}).`,
      contractAddress: periodAnchorAddress,
      rpcUrl,
      onChainHash: onChainRoot,
      alertRaised,
    };
  } catch (error) {
    return {
      status: 'RPC_ERROR',
      message:
        error instanceof Error
          ? error.message
          : 'Unable to query PeriodAnchor or IntegrityMonitor.',
      contractAddress: periodAnchorAddress,
      rpcUrl,
    };
  }
}
