import path from 'node:path';
import { setPausedAll } from '../deployment/contractOps.js';

export async function unpauseContracts(networkFolder) {
  return setPausedAll(false, networkFolder);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const results = await unpauseContracts();
  console.log(JSON.stringify(results, null, 2));
}
