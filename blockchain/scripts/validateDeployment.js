import path from 'node:path';
import { validateDeployment } from '../deployment/contractOps.js';

export { validateDeployment };

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const report = await validateDeployment();
  console.log(JSON.stringify(report, null, 2));
}
