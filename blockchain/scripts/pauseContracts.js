import path from 'node:path';
import { setPausedAll } from '../deployment/contractOps.js';

export async function pauseContracts(networkFolder) {
  return setPausedAll(true, networkFolder);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const results = await pauseContracts();
  console.log(JSON.stringify(results, null, 2));
}
