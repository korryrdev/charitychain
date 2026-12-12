import { artifacts, network } from 'hardhat';
import { createProviderClient } from '../../deployment/viemCompat.js';
import { DEFAULT_FALLBACK_KES_PER_USD_SCALED } from '../../deployment/deploymentConfig.js';

async function deployOne(web3, from, contractName, args = []) {
  const artifact = await artifacts.readArtifact(contractName);
  const contract = new web3.eth.Contract(artifact.abi);
  return contract.deploy({ data: artifact.bytecode, arguments: args }).send({ from, gas: '5000000' });
}

export async function deployFullSuite() {
  const conn = await network.connect();
  const web3 = createProviderClient(conn.provider);
  const [admin, relayer, sig1, sig2, sig3, oracle, outsider, fourthSig] = await web3.eth.getAccounts();

  const evidenceRegistry = await deployOne(web3, admin, 'EvidenceRegistry', [admin]);
  const signatoryRegistry = await deployOne(web3, admin, 'SignatoryRegistry', [admin, [sig1, sig2, sig3]]);
  const donationLedger = await deployOne(web3, admin, 'DonationLedger', [admin, relayer]);
  const caseWorkflow = await deployOne(web3, admin, 'CaseWorkflow', [
    admin,
    relayer,
    signatoryRegistry.options.address
  ]);
  const periodAnchor = await deployOne(web3, admin, 'PeriodAnchor', [admin, relayer]);
  const mockFeed = await deployOne(web3, admin, 'MockChainlinkAggregator', [
    8,
    DEFAULT_FALLBACK_KES_PER_USD_SCALED,
    'USD / KES'
  ]);
  const chainlinkFx = await deployOne(web3, admin, 'ChainlinkFxAndAutomation', [
    admin,
    relayer,
    periodAnchor.options.address,
    mockFeed.options.address,
    DEFAULT_FALLBACK_KES_PER_USD_SCALED
  ]);
  const relayerRole = await periodAnchor.methods.RELAYER_ROLE().call();
  await periodAnchor.methods.grantRole(relayerRole, chainlinkFx.options.address).send({ from: admin, gas: '200000' });

  const integrityMonitor = await deployOne(web3, admin, 'IntegrityMonitor', [
    admin,
    relayer,
    oracle,
    periodAnchor.options.address
  ]);

  return {
    conn,
    web3,
    accounts: { admin, relayer, sig1, sig2, sig3, oracle, outsider, fourthSig },
    contracts: {
      evidenceRegistry,
      signatoryRegistry,
      donationLedger,
      caseWorkflow,
      periodAnchor,
      mockFeed,
      chainlinkFx,
      integrityMonitor
    }
  };
}

export async function signRegistryRotation({
  conn,
  registryAddress,
  chainId,
  action,
  signatory,
  nonce,
  deadline,
  signer
}) {
  const isAdd = action === 'add';
  const primaryType = isAdd ? 'AddSignatory' : 'RemoveSignatory';
  const typedData = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' }
      ],
      [primaryType]: [
        { name: 'signatory', type: 'address' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' }
      ]
    },
    primaryType,
    domain: {
      name: 'CharityChain SignatoryRegistry',
      version: '1',
      chainId,
      verifyingContract: registryAddress
    },
    message: {
      signatory,
      nonce,
      deadline
    }
  };
  return conn.provider.request({
    method: 'eth_signTypedData_v4',
    params: [signer, JSON.stringify(typedData)]
  });
}

export async function signCaseRelease({
  conn,
  workflowAddress,
  chainId,
  caseId,
  amountMinor,
  nonce,
  deadline,
  signer
}) {
  const typedData = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' }
      ],
      ReleaseAuthorization: [
        { name: 'caseId', type: 'bytes32' },
        { name: 'amountMinor', type: 'uint64' },
        { name: 'nonce', type: 'uint64' },
        { name: 'deadline', type: 'uint64' }
      ]
    },
    primaryType: 'ReleaseAuthorization',
    domain: {
      name: 'CharityChain CaseWorkflow',
      version: '1',
      chainId,
      verifyingContract: workflowAddress
    },
    message: {
      caseId,
      amountMinor,
      nonce,
      deadline
    }
  };
  return conn.provider.request({
    method: 'eth_signTypedData_v4',
    params: [signer, JSON.stringify(typedData)]
  });
}
