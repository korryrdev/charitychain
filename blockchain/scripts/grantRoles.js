import path from 'node:path';
import { updateRole } from '../deployment/contractOps.js';

export async function grantRole(options = {}) {
  return updateRole({ action: 'grant', ...options });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const result = await grantRole();
  console.log(JSON.stringify(result, null, 2));
}
