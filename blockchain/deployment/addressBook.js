import fs from 'node:fs/promises';
import path from 'node:path';
import { networkFolderForChainId } from './deploymentConfig.js';

const DEPLOYMENTS_DIR = path.resolve(import.meta.dirname, '../deployments');

export function resolveAddressesPath(folderOrChainId) {
  const folder =
    typeof folderOrChainId === 'number' || /^\d+$/.test(String(folderOrChainId))
      ? networkFolderForChainId(Number(folderOrChainId))
      : String(folderOrChainId || 'localhost');
  return path.join(DEPLOYMENTS_DIR, folder, 'addresses.json');
}

export async function readAddressBook(folderOrChainId = 'localhost') {
  const filePath = resolveAddressesPath(folderOrChainId);
  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw);
}

export async function writeAddressBook(folderOrChainId, addresses) {
  const filePath = resolveAddressesPath(folderOrChainId);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(addresses, null, 2)}\n`, 'utf8');
  return filePath;
}
