'use strict';

import { PERMISSIONS } from '../../constants/permissions.js';
import { AuthorizationError } from '../../errors/AuthorizationError.js';

export function assertCanReadBlockchainAudit(auth) {
  if (!auth.permissions.includes(PERMISSIONS.AUDIT_READ)) throw new AuthorizationError();
}

export function assertCanManageBlockchainAudit(auth) {
  if (!auth.permissions.includes(PERMISSIONS.SYSTEM_ADMINISTER)) throw new AuthorizationError();
}

export function assertCanOperateDigestAnchor(auth) {
  if (
    !auth.permissions.includes(PERMISSIONS.SYSTEM_ADMINISTER) &&
    !auth.permissions.includes(PERMISSIONS.FORENSICS_INVESTIGATE)
  ) {
    throw new AuthorizationError();
  }
}

export function assertCanMonitorBlockchainAudit(auth) {
  if (
    !auth.permissions.includes(PERMISSIONS.SYSTEM_ADMINISTER) &&
    !auth.permissions.includes(PERMISSIONS.FORENSICS_INVESTIGATE) &&
    !auth.permissions.includes(PERMISSIONS.AUDIT_READ)
  ) {
    throw new AuthorizationError();
  }
}
