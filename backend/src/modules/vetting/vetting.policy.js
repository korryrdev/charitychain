import { PERMISSIONS } from '../../constants/permissions.js';
import { AuthorizationError } from '../../errors/AuthorizationError.js';

export function assertCanExecuteVetting(auth) {
  if (!auth.permissions.includes(PERMISSIONS.VETTING_EXECUTE)) throw new AuthorizationError();
}

export function assertCanManageVettingPolicy(auth) {
  if (!auth.permissions.includes(PERMISSIONS.VETTING_POLICY_MANAGE)) throw new AuthorizationError();
}

export function assertCanManageEligibilityCriteria(auth) {
  const allowed = [
    PERMISSIONS.VETTING_POLICY_MANAGE,
    PERMISSIONS.POLICY_MANAGE,
    PERMISSIONS.SYSTEM_ADMINISTER,
  ];
  if (!auth.permissions.some((permission) => allowed.includes(permission))) {
    throw new AuthorizationError();
  }
}

export function assertCanReadVettingPolicies(auth) {
  const allowed = [
    PERMISSIONS.VETTING_POLICY_MANAGE,
    PERMISSIONS.POLICY_MANAGE,
    PERMISSIONS.SYSTEM_ADMINISTER,
    PERMISSIONS.VETTING_EXECUTE,
    PERMISSIONS.APPLICATION_REVIEW,
    PERMISSIONS.APPLICATION_APPROVE,
    PERMISSIONS.COMMITTEE_MANAGE,
    PERMISSIONS.AUDIT_READ,
  ];
  if (!auth.permissions.some((permission) => allowed.includes(permission))) {
    throw new AuthorizationError();
  }
}

export function assertCanEvaluateChecklist(auth) {
  const allowed = [
    PERMISSIONS.APPLICATION_REVIEW,
    PERMISSIONS.APPLICATION_APPROVE,
    PERMISSIONS.COMMITTEE_MANAGE,
    PERMISSIONS.SYSTEM_ADMINISTER,
  ];
  if (!auth.permissions.some((permission) => allowed.includes(permission))) {
    throw new AuthorizationError();
  }
}

export function assertCanReadVetting(auth, run) {
  if (
    run.application?.student?.userId === auth.user.id ||
    auth.permissions.some((permission) => [PERMISSIONS.VETTING_EXECUTE, PERMISSIONS.APPLICATION_REVIEW].includes(permission))
  ) {
    return;
  }
  throw new AuthorizationError();
}
