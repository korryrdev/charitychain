import path from 'node:path';
import { updateRole } from '../deployment/contractOps.js';

export async function revokeRole(options = {}) {
  return updateRole({ action: 'revoke', ...options });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const result = await revokeRole();
  console.log(JSON.stringify(result, null, 2));
}
