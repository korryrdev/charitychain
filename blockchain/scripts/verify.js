import path from 'node:path';
import { buildVerificationManifest } from '../deployment/contractOps.js';

export { buildVerificationManifest };

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const networkFolder = process.env.BLOCKCHAIN_NETWORK || 'polygon-amoy';
  const manifest = await buildVerificationManifest(networkFolder);
  console.log(JSON.stringify(manifest, null, 2));
}
