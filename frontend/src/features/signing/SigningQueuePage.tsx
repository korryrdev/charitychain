import React, { useMemo, useState } from 'react';
import { getAddress, keccak256, stringToBytes } from 'viem';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useInRouterContext, useLocation } from 'react-router-dom';
import { api } from '@/lib/api';
import { fetchRegisteredSignatories } from '@/lib/web3Verify';
import { StatusChip } from '@/components/StatusChip';
import { Money } from '@/components/Money';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileCode,
  KeyRound,
  Lock,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import type { CaseRecord } from '@/types';

const ZERO_CONTRACT_FALLBACK = '0x0000000000000000000000000000000000000001';

function buildEip712TypedData(
  c: CaseRecord,
  chainId: number,
  verifyingContract: string,
  nonce: number,
  deadline: number
) {
  const caseIdBytes32 = keccak256(stringToBytes(`malkia:v1:case:${c.id.toLowerCase()}`));
  const amountMinor = Number(c.approvedAmountMinor || c.requestedAmountMinor);

  return {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      ReleaseAuthorization: [
        { name: 'caseId', type: 'bytes32' },
        { name: 'amountMinor', type: 'uint64' },
        { name: 'nonce', type: 'uint64' },
        { name: 'deadline', type: 'uint64' },
      ],
    },
    primaryType: 'ReleaseAuthorization',
    domain: {
      name: 'CharityChain CaseWorkflow',
      version: '1',
      chainId,
      verifyingContract,
    },
    message: {
      caseId: caseIdBytes32,
      amountMinor,
      nonce,
      deadline,
    },
  };
}

export const SigningQueuePage: React.FC = () => {
  const inRouter = useInRouterContext();
  const casesPath = inRouter ? undefined : '/app/cases';
  return <SigningQueueInner inRouter={inRouter} fallbackCasesPath={casesPath} />;
};

const RouterPathResolver: React.FC<{ children: (casesPath: string) => React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  const casesPath = '/app/cases';
  return <>{children(casesPath)}</>;
};

const SigningQueueInner: React.FC<{ inRouter: boolean; fallbackCasesPath?: string }> = ({
  inRouter,
  fallbackCasesPath,
}) => {
  const queryClient = useQueryClient();

  const [connectedWallet, setConnectedWallet] = useState<string | null>(null);
  const [connectedChainId, setConnectedChainId] = useState<number>(
    Number(import.meta.env?.VITE_CHAIN_ID || 80002)
  );
  const [lastSignatureHex, setLastSignatureHex] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [signingModalCase, setSigningModalCase] = useState<CaseRecord | null>(null);
  const [modalDeadline, setModalDeadline] = useState<number>(0);
  const [isSigningLive, setIsSigningLive] = useState(false);

  const hasBrowserProvider =
    typeof window !== 'undefined' && Boolean((window as unknown as { ethereum?: any }).ethereum);

  const verifyingContract =
    (import.meta.env?.VITE_CASE_WORKFLOW_ADDRESS as string | undefined) || ZERO_CONTRACT_FALLBACK;

  const { data: registryInfo } = useQuery({
    queryKey: ['signatory-registry'],
    queryFn: () => fetchRegisteredSignatories(),
  });

  const {
    data: cases = [],
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['cases'],
    queryFn: () => api.getCases(),
  });

  const signingCases = useMemo(
    () => cases.filter((c) => c.state === 'APPROVED' || c.state === 'AUTHORIZED'),
    [cases]
  );

  const queueStats = useMemo(() => {
    const awaiting = signingCases.filter((c) => c.state === 'APPROVED');
    const authorized = signingCases.filter((c) => c.state === 'AUTHORIZED');
    return {
      awaitingCount: awaiting.length,
      awaitingMinor: awaiting.reduce(
        (sum, c) => sum + Number(c.approvedAmountMinor || c.requestedAmountMinor || 0),
        0
      ),
      authorizedCount: authorized.length,
      registeredCount: registryInfo?.configured ? registryInfo.signatories.length : null,
    };
  }, [signingCases, registryInfo]);

  const isRegisteredOnChain = useMemo(() => {
    if (!connectedWallet || !registryInfo?.configured || !registryInfo.signatories.length) {
      return null;
    }
    return registryInfo.signatories.some(
      (addr) => addr.toLowerCase() === connectedWallet.toLowerCase()
    );
  }, [connectedWallet, registryInfo]);

  const connectMetaMask = async () => {
    setWalletError(null);
    const ethereum = (window as unknown as { ethereum?: any }).ethereum;
    if (!ethereum) {
      setWalletError(
        'No EIP-1193 browser wallet (MetaMask, Rabby, or hardware bridge) detected in this browser.'
      );
      return;
    }
    try {
      const accounts = (await ethereum.request({ method: 'eth_requestAccounts' })) as string[];
      if (!accounts?.length) {
        setWalletError('Wallet connection returned no accounts.');
        return;
      }
      const rawChainId = (await ethereum.request({ method: 'eth_chainId' })) as string | number;
      const chainId =
        typeof rawChainId === 'string'
          ? parseInt(rawChainId, rawChainId.startsWith('0x') ? 16 : 10)
          : Number(rawChainId);
      setConnectedWallet(getAddress(accounts[0]));
      setConnectedChainId(chainId);
    } catch (err: unknown) {
      setWalletError(err instanceof Error ? err.message : 'Could not connect browser wallet.');
    }
  };

  const modalTypedData = useMemo(() => {
    if (!signingModalCase) return null;
    return buildEip712TypedData(
      signingModalCase,
      connectedChainId,
      verifyingContract,
      0,
      modalDeadline
    );
  }, [signingModalCase, connectedChainId, verifyingContract, modalDeadline]);

  const signMutation = useMutation({
    mutationFn: async (targetCase: CaseRecord) => {
      if (!connectedWallet) {
        throw new Error('Connect a signatory wallet via MetaMask/EIP-1193 before signing.');
      }
      const ethereum = (window as unknown as { ethereum?: any }).ethereum;
      if (!ethereum) {
        throw new Error('Browser wallet is not connected.');
      }

      setIsSigningLive(true);
      setWalletError(null);

      const amountMinor = Number(targetCase.approvedAmountMinor || targetCase.requestedAmountMinor);
      const deadline = modalDeadline || Math.floor(Date.now() / 1000) + 7 * 86400;
      const typedData = buildEip712TypedData(
        targetCase,
        connectedChainId,
        verifyingContract,
        0,
        deadline
      );

      const signatureHex = (await ethereum.request({
        method: 'eth_signTypedData_v4',
        params: [connectedWallet, JSON.stringify(typedData)],
      })) as string;

      setLastSignatureHex(signatureHex);
      return api.signReleaseAuthorization(targetCase.id, {
        signer: connectedWallet,
        signature: signatureHex,
        amountMinor,
        nonce: 0,
        deadline,
        chainId: connectedChainId,
        verifyingContract,
        signMethod: 'METAMASK_EIP712',
      });
    },
    onSuccess: () => {
      setIsSigningLive(false);
      setSigningModalCase(null);
      queryClient.invalidateQueries({ queryKey: ['cases'] });
      queryClient.invalidateQueries({ queryKey: ['fund-flow-graph'] });
    },
    onError: (err: unknown) => {
      setIsSigningLive(false);
      setWalletError(err instanceof Error ? err.message : 'EIP-712 signature failed.');
    },
  });

  const confirmSignature = () => {
    if (!signingModalCase) return;
    signMutation.mutate(signingModalCase);
  };

  return (
    <div className="access-workspace signing-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Release governance</p>
          <h1>Signing queue</h1>
          <p className="cc-policy-lead">
            Collect two independent EIP-712 signatory authorizations on approved cases before finance can disburse funds.
          </p>
        </div>

        <div className="cc-cases-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{isFetching ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            className={`cc-btn cc-btn--sm ${connectedWallet ? 'cc-btn--primary' : 'cc-btn--secondary'}`}
            onClick={connectMetaMask}
          >
            <PlugZap size={15} strokeWidth={2} aria-hidden="true" />
            <span>
              {connectedWallet
                ? `MetaMask: ${connectedWallet.slice(0, 6)}...${connectedWallet.slice(-4)}`
                : 'Connect MetaMask (Web3.js)'}
            </span>
          </button>
        </div>
      </header>

      {walletError && (
        <div className="cc-notice cc-notice--warning cc-access-banner" role="alert">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <p>{walletError}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss wallet message"
            onClick={() => setWalletError(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {lastSignatureHex && (
        <div className="cc-notice cc-notice--success cc-access-banner" role="status">
          <ShieldCheck size={18} strokeWidth={2} aria-hidden="true" />
          <p className="cc-signing-hash">Last EIP-712 signature recorded: {lastSignatureHex}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss signature confirmation"
            onClick={() => setLastSignatureHex(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <section className={`cc-health-hero ${connectedWallet ? 'is-ok' : ''}`} aria-label="Signatory wallet status">
        <div className="cc-health-hero__left">
          <span className="cc-health-hero__icon" aria-hidden="true">
            <Wallet size={20} strokeWidth={1.9} />
          </span>
          <div>
            <h2>{connectedWallet ? 'Hardware / Extension Signer Ready' : 'Wallet Connection Required'}</h2>
            <p>
              {connectedWallet
                ? `Connected EIP-1193 Signatory Wallet (Chain ID ${connectedChainId}) · ${connectedWallet}`
                : hasBrowserProvider
                  ? 'Wallet Detected — Connect MetaMask to Authorize Releases'
                  : 'No Browser Wallet Extension Detected'}
            </p>
          </div>
        </div>

        <div className="cc-signing-badges">
          <span className="cc-signing-domain" title="EIP-712 typed domain">
            Domain: CharityChain CaseWorkflow v1
          </span>
          {isRegisteredOnChain === false && (
            <span className="cc-health-pill is-warn">
              <AlertTriangle size={13} aria-hidden="true" />
              Wallet not in on-chain SignatoryRegistry
            </span>
          )}
          {isRegisteredOnChain === true && (
            <span className="cc-health-pill is-ok">
              <ShieldCheck size={13} aria-hidden="true" />
              Verified on SignatoryRegistry
            </span>
          )}
        </div>
      </section>

      <section className="cc-policy-summary" aria-label="Signing queue summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Awaiting signatures</span>
            <KeyRound size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{queueStats.awaitingCount}</strong>
          <p className="cc-policy-stat__sub">
            Total value: <Money amountMinor={queueStats.awaitingMinor} />
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">2-of-3 authorized</span>
            <CheckCircle2 size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{queueStats.authorizedCount}</strong>
          <p className="cc-policy-stat__sub">Ready for treasury disbursement</p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Quorum rule</span>
            <Lock size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">2 of 3</strong>
          <p className="cc-policy-stat__sub">
            {queueStats.registeredCount !== null
              ? `${queueStats.registeredCount} on-chain signatories registered`
              : 'Distinct signatory approvals required'}
          </p>
        </article>
      </section>

      {isLoading ? (
        <div className="cc-policy-card">
          <p className="cc-registry-muted">Loading release queue…</p>
        </div>
      ) : signingCases.length === 0 ? (
        <section className="cc-policy-card cc-cases-empty" aria-label="Empty signing queue">
          <span className="cc-empty__icon" aria-hidden="true">
            <KeyRound size={24} strokeWidth={1.6} />
          </span>
          <h2>No cases currently awaiting signatory release authorizations</h2>
          <p>
            Approved aid cases appear here automatically once the Malkia Committee completes its review and sets an approved amount.
          </p>
          <div className="cc-cases-actions">
            {inRouter ? (
              <RouterPathResolver>
                {(resolvedPath) => (
                  <Link to={resolvedPath} className="cc-btn cc-btn--secondary cc-btn--sm">
                    <span>View aid cases</span>
                    <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                  </Link>
                )}
              </RouterPathResolver>
            ) : (
              <a href={fallbackCasesPath ?? '/app/cases'} className="cc-btn cc-btn--secondary cc-btn--sm">
                <span>View aid cases</span>
                <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
              </a>
            )}
          </div>
        </section>
      ) : (
        <div className="cc-signing-list">
          {signingCases.map((c) => {
            const hasSigned = Boolean(
              connectedWallet &&
                c.signatorySignatures.some(
                  (s) => s.signer.toLowerCase() === connectedWallet.toLowerCase()
                )
            );
            const isAuthorized = c.state === 'AUTHORIZED';

            return (
              <article key={c.id} className="cc-policy-card cc-signing-card">
                <div className="cc-signing-card__top">
                  <div className="cc-signing-card__main">
                    <div className="cc-signing-card__badges">
                      <strong className="cc-cases-ref">{c.caseNumber}</strong>
                      <span className="cc-cases-cat">{c.needCategory}</span>
                      <StatusChip status={c.state} />
                    </div>
                    <p className="cc-signing-card__group">{c.subGroupName}</p>
                    <p className="cc-signing-card__quote">&ldquo;{c.justification}&rdquo;</p>
                  </div>

                  <div className="cc-signing-card__amount">
                    <span>Approved release amount</span>
                    <Money
                      amountMinor={c.approvedAmountMinor || c.requestedAmountMinor}
                      className="cc-signing-amount-val"
                    />
                  </div>
                </div>

                <div className="cc-signing-card__footer">
                  <div className="cc-signing-card__sigs">
                    <div className="cc-signing-card__sighead">
                      <Lock size={14} strokeWidth={2} aria-hidden="true" />
                      <span>Signatures Collected: {c.signatorySignatures.length} of 2 required</span>
                    </div>
                    <div className="cc-signing-card__sigpills">
                      {c.signatorySignatures.map((sig, idx) => {
                        const isCurrentActive = Boolean(
                          connectedWallet &&
                            sig.signer.toLowerCase() === connectedWallet.toLowerCase()
                        );
                        return (
                          <span
                            key={`${sig.signer}-${idx}`}
                            className={`cc-signing-signer${isCurrentActive ? ' is-me' : ''}`}
                          >
                            Signer #{idx + 1}: {sig.signer.slice(0, 6)}...{sig.signer.slice(-4)}
                          </span>
                        );
                      })}
                      {c.signatorySignatures.length < 2 && (
                        <span className="cc-signing-await">
                          Awaiting {2 - c.signatorySignatures.length} more signature
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    {isAuthorized ? (
                      <span className="cc-health-pill is-ok">
                        <CheckCircle2 size={14} aria-hidden="true" />
                        Release 2-of-3 Authorized for Payout
                      </span>
                    ) : hasSigned ? (
                      <span className="cc-health-pill is-ok">
                        Signed by connected wallet (switch wallet for 2nd signature)
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="cc-btn cc-btn--primary cc-btn--sm"
                        onClick={() => {
                          setModalDeadline(Math.floor(Date.now() / 1000) + 7 * 86400);
                          setSigningModalCase(c);
                        }}
                      >
                        <KeyRound size={15} strokeWidth={2} aria-hidden="true" />
                        <span>Sign EIP-712 Release</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {signingModalCase && modalTypedData && (
        <div
          className="cc-overlay cc-overlay--top"
          role="dialog"
          aria-modal="true"
          aria-label="Sign EIP-712 Release Authorization"
          onMouseDown={() => setSigningModalCase(null)}
        >
          <div className="cc-signing-modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="cc-signing-modal__head">
              <h2>
                <FileCode size={18} strokeWidth={1.9} aria-hidden="true" />
                <span>Sign EIP-712 Release Authorization</span>
              </h2>
              <button
                type="button"
                className="cc-icon-btn cc-access-banner__close"
                aria-label="Close signing preview"
                onClick={() => setSigningModalCase(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="cc-signing-modal__body">
              <div className="cc-signing-codebox">
                <div className="cc-signing-codebox__title">EIP-712 Domain Separator</div>
                <pre>
                  {`name: "${modalTypedData.domain.name}"\nversion: "${modalTypedData.domain.version}"\nchainId: ${modalTypedData.domain.chainId}\nverifyingContract: ${modalTypedData.domain.verifyingContract}`}
                </pre>
              </div>

              <div className="cc-signing-codebox">
                <div className="cc-signing-codebox__title">ReleaseAuthorization Typed Message</div>
                <div className="cc-signing-codebox__lines">
                  <div>caseRef: {signingModalCase.caseNumber}</div>
                  <div>caseId (bytes32): {modalTypedData.message.caseId}</div>
                  <div>amountMinor: {modalTypedData.message.amountMinor} (KES)</div>
                  <div>nonce: {modalTypedData.message.nonce}</div>
                  <div>deadline: {new Date(modalTypedData.message.deadline * 1000).toISOString()}</div>
                </div>
              </div>

              <div className="cc-notice cc-notice--info">
                <ShieldCheck size={17} aria-hidden="true" />
                <p>
                  {connectedWallet ? (
                    <>
                      Will invoke <code>eth_signTypedData_v4</code> via <strong>Web3.js</strong> using connected wallet{' '}
                      <code>{connectedWallet}</code>.
                    </>
                  ) : (
                    'Connect your MetaMask/EIP-1193 wallet first to sign this typed payload.'
                  )}
                </p>
              </div>
            </div>

            <div className="cc-signing-modal__foot">
              <button
                type="button"
                className="cc-btn cc-btn--secondary cc-btn--sm"
                onClick={() => setSigningModalCase(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="cc-btn cc-btn--primary cc-btn--sm"
                disabled={!connectedWallet || isSigningLive}
                onClick={confirmSignature}
              >
                <KeyRound size={15} strokeWidth={2} aria-hidden="true" />
                <span>{isSigningLive ? 'Signing…' : 'Sign with MetaMask'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
