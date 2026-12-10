'use strict';

import { ROLES } from '../../constants/roles.js';

export const FEEDBACK_GROUPS = Object.freeze({
  ADMIN: {
    code: 'ADMIN',
    label: 'Administration',
    description: 'System administrators, account access & governance oversight'
  },
  COMMITTEE: {
    code: 'COMMITTEE',
    label: 'Committee',
    description: 'Vetting committee, signatories & student aid approvals'
  },
  CLERK: {
    code: 'CLERK',
    label: 'Clerk & Inventory Desk',
    description: 'Physical donations, stock batches & student goods collections'
  },
  FINANCE: {
    code: 'FINANCE',
    label: 'Finance & Disbursements',
    description: 'Payouts, bank deposits & financial reconciliation'
  },
  AUDITOR: {
    code: 'AUDITOR',
    label: 'Auditor & Forensics',
    description: 'Audit trail verification, anomalies & blockchain ledger'
  },
  STUDENT: {
    code: 'STUDENT',
    label: 'Students',
    description: 'Beneficiary students & assistance applicants'
  },
  DONOR: {
    code: 'DONOR',
    label: 'Donors',
    description: 'Community & institutional donors'
  }
});

export const FEEDBACK_GROUP_CODES = Object.freeze(Object.keys(FEEDBACK_GROUPS));

const ROLE_TO_GROUP = Object.freeze({
  [ROLES.ADMINISTRATOR]: 'ADMIN',
  [ROLES.SYSTEM_ADMIN]: 'ADMIN',
  [ROLES.COMMITTEE_MEMBER]: 'COMMITTEE',
  [ROLES.SIGNATORY]: 'COMMITTEE',
  [ROLES.SUBGROUP_REP]: 'COMMITTEE',
  [ROLES.CLERK]: 'CLERK',
  [ROLES.INVENTORY_SUPERVISOR]: 'CLERK',
  [ROLES.PHARMACY_CUSTODIAN]: 'CLERK',
  [ROLES.FINANCE_OPERATOR]: 'FINANCE',
  [ROLES.TREASURER]: 'FINANCE',
  [ROLES.AUDITOR]: 'AUDITOR',
  [ROLES.MEMBER_AUDITOR]: 'AUDITOR',
  [ROLES.STUDENT]: 'STUDENT',
  [ROLES.DONOR]: 'DONOR'
});

const GROUP_PRIORITY = ['ADMIN', 'COMMITTEE', 'CLERK', 'FINANCE', 'AUDITOR', 'STUDENT', 'DONOR'];

const RECIPIENT_MATRIX = Object.freeze({
  STUDENT: ['COMMITTEE', 'ADMIN', 'CLERK', 'FINANCE'],
  DONOR: ['ADMIN', 'CLERK', 'COMMITTEE', 'FINANCE'],
  CLERK: ['COMMITTEE', 'ADMIN', 'FINANCE', 'AUDITOR', 'STUDENT', 'DONOR'],
  COMMITTEE: ['ADMIN', 'CLERK', 'FINANCE', 'AUDITOR', 'STUDENT', 'DONOR'],
  FINANCE: ['ADMIN', 'COMMITTEE', 'CLERK', 'AUDITOR', 'STUDENT', 'DONOR'],
  AUDITOR: ['ADMIN', 'COMMITTEE', 'CLERK', 'FINANCE'],
  ADMIN: ['CLERK', 'COMMITTEE', 'FINANCE', 'AUDITOR', 'STUDENT', 'DONOR']
});

export function resolveUserRoleGroups(roles = []) {
  const found = new Set();
  for (const role of Array.isArray(roles) ? roles : []) {
    const group = ROLE_TO_GROUP[String(role || '').toUpperCase()];
    if (group) found.add(group);
  }
  if (found.size === 0) {
    found.add('DONOR');
  }
  return GROUP_PRIORITY.filter((group) => found.has(group));
}

export function resolvePrimaryRoleGroup(roles = []) {
  return resolveUserRoleGroups(roles)[0] ?? 'DONOR';
}

export function getAllowedRecipientGroups(userGroups = []) {
  const allowed = new Set();
  for (const group of userGroups) {
    for (const target of RECIPIENT_MATRIX[group] ?? RECIPIENT_MATRIX.DONOR) {
      allowed.add(target);
    }
  }
  return GROUP_PRIORITY.filter((code) => allowed.has(code)).map((code) => FEEDBACK_GROUPS[code]);
}
