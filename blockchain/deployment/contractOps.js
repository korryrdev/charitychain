import { artifacts, network } from 'hardhat';
import { createProviderClient } from './viemCompat.js';
import { readAddressBook } from './addressBook.js';
import {
  DEFAULT_FALLBACK_KES_PER_USD_SCALED,
  PAUSABLE_CONTRACTS
} from './deploymentConfig.js';
import { DEPLOYMENT_ORDER, EXPECTED_ROLE_BINDINGS } from './deploymentOrder.js';

export async function connectManifest(networkFolder = process.env.BLOCKCHAIN_NETWORK || 'localhost') {
  const connection = await network.connect();
  const web3 = createProviderClient(connection.provider);
  const accounts = await web3.eth.getAccounts();
  const chainId = Number(await web3.eth.getChainId());
  const folder =
    networkFolder ||
    (chainId === 80002 ? 'polygon-amoy' : chainId === 137 ? 'polygon-mainnet' : 'localhost');
  const addresses = await readAddressBook(folder);
  return { connection, web3, accounts, admin: accounts[0] ?? addresses.admin, addresses, folder };
}

export async function updateRole({
  action,
  contractName = process.env.TARGET_CONTRACT,
  roleName = process.env.TARGET_ROLE,
  account = process.env.TARGET_ACCOUNT,
  networkFolder
}) {
  if (!contractName || !roleName || !account) {
    throw new Error('TARGET_CONTRACT, TARGET_ROLE, and TARGET_ACCOUNT are required.');
  }
  const { web3, admin, addresses } = await connectManifest(networkFolder);
  const contractAddress = addresses[contractName];
  if (!contractAddress) {
    throw new Error(`No deployed address for ${contractName} in address book.`);
  }
  const artifact = await artifacts.readArtifact(contractName);
  const contract = new web3.eth.Contract(artifact.abi, contractAddress);
  const roleBytes32 = /^0x[a-fA-F0-9]{64}$/.test(roleName)
    ? roleName
    : await contract.methods[roleName]().call();

  if (action === 'grant') {
    await contract.methods.grantRole(roleBytes32, account).send({ from: admin, gas: '200000' });
  } else {
    await contract.methods.revokeRole(roleBytes32, account).send({ from: admin, gas: '200000' });
  }
  return { contractName, contractAddress, roleName, roleBytes32, account, action };
}

export async function setPausedAll(shouldPause, networkFolder) {
  const { web3, admin, addresses } = await connectManifest(networkFolder);
  const results = [];

  for (const contractName of PAUSABLE_CONTRACTS) {
    const address = addresses[contractName];
    if (!address) continue;
    const artifact = await artifacts.readArtifact(contractName);
    const contract = new web3.eth.Contract(artifact.abi, address);
    const currentlyPaused = Boolean(await contract.methods.paused().call());
    if (shouldPause && !currentlyPaused) {
      await contract.methods.pause().send({ from: admin, gas: '200000' });
    } else if (!shouldPause && currentlyPaused) {
      await contract.methods.unpause().send({ from: admin, gas: '200000' });
    }
    results.push({ contractName, address, paused: shouldPause });
  }
  return results;
}

export async function validateDeployment({ web3: providedWeb3, addresses: providedAddresses } = {}) {
  const ctx = providedWeb3 && providedAddresses
    ? { web3: providedWeb3, addresses: providedAddresses }
    : await connectManifest();
  const { web3, addresses } = ctx;

  for (const name of DEPLOYMENT_ORDER) {
    const address = addresses[name];
    if (!address) {
      throw new Error(`Missing contract address for ${name}.`);
    }
    const code = await web3.eth.getCode(address);
    if (!code || code === '0x') {
      throw new Error(`No bytecode deployed at ${name} (${address}).`);
    }
  }

  for (const binding of EXPECTED_ROLE_BINDINGS) {
    const artifact = await artifacts.readArtifact(binding.contract);
    const contract = new web3.eth.Contract(artifact.abi, addresses[binding.contract]);
    const roleHash = await contract.methods[binding.role]().call();
    const grantee = addresses[binding.granteeKey];
    if (!grantee) {
      throw new Error(`Missing grantee "${binding.granteeKey}" in manifest.`);
    }
    const granted = Boolean(await contract.methods.hasRole(roleHash, grantee).call());
    if (!granted) {
      throw new Error(`${binding.contract}.${binding.role} not granted to ${grantee}.`);
    }
  }

  const wfArtifact = await artifacts.readArtifact('CaseWorkflow');
  const workflow = new web3.eth.Contract(wfArtifact.abi, addresses.CaseWorkflow);
  const regAddress = String(await workflow.methods.signatoryRegistry().call());
  if (regAddress.toLowerCase() !== String(addresses.SignatoryRegistry).toLowerCase()) {
    throw new Error('CaseWorkflow signatoryRegistry mismatch.');
  }

  const imArtifact = await artifacts.readArtifact('IntegrityMonitor');
  const monitor = new web3.eth.Contract(imArtifact.abi, addresses.IntegrityMonitor);
  const anchorAddress = String(await monitor.methods.periodAnchor().call());
  if (anchorAddress.toLowerCase() !== String(addresses.PeriodAnchor).toLowerCase()) {
    throw new Error('IntegrityMonitor periodAnchor mismatch.');
  }

  return { valid: true, contracts: DEPLOYMENT_ORDER.length };
}

export async function buildVerificationManifest(networkFolder) {
  const addresses = await readAddressBook(networkFolder);
  return [
    { contract: 'EvidenceRegistry', address: addresses.EvidenceRegistry, args: [addresses.admin] },
    {
      contract: 'SignatoryRegistry',
      address: addresses.SignatoryRegistry,
      args: [addresses.admin, addresses.signatories]
    },
    {
      contract: 'DonationLedger',
      address: addresses.DonationLedger,
      args: [addresses.admin, addresses.relayer]
    },
    {
      contract: 'CaseWorkflow',
      address: addresses.CaseWorkflow,
      args: [addresses.admin, addresses.relayer, addresses.SignatoryRegistry]
    },
    {
      contract: 'PeriodAnchor',
      address: addresses.PeriodAnchor,
      args: [addresses.admin, addresses.relayer]
    },
    {
      contract: 'ChainlinkFxAndAutomation',
      address: addresses.ChainlinkFxAndAutomation,
      args: [
        addresses.admin,
        addresses.relayer,
        addresses.PeriodAnchor,
        addresses.ChainlinkUsdKesFeed,
        DEFAULT_FALLBACK_KES_PER_USD_SCALED
      ]
    },
    {
      contract: 'IntegrityMonitor',
      address: addresses.IntegrityMonitor,
      args: [addresses.admin, addresses.relayer, addresses.oracle, addresses.PeriodAnchor]
    }
  ];
}
