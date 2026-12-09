import { describe, expect, it } from 'vitest';
import { NAVIGATION, allowedNavigation } from '../navigation';
describe('portal navigation', () => {
  it('only exposes routes allowed by server-issued role and permissions', () => {
    const clerk = { roles: ['CLERK'], permissions: ['physical-donation:record', 'inventory:read'] };
    expect(allowedNavigation(NAVIGATION.operations, clerk).map((item) => item.to)).toEqual([
      '/clerk',
      '/clerk/receive',
      '/clerk/inventory',
      '/clerk/rejected',
      '/inventory',
      '/inventory/stock',
    ]);
    expect(allowedNavigation(NAVIGATION.governance, clerk)).toEqual([]);
  });

  it('exposes administration navigation to SYSTEM_ADMIN and ADMINISTRATOR permissions', () => {
    const sysAdmin = {
      roles: ['SYSTEM_ADMIN'],
      permissions: ['system:administer', 'user:manage', 'role:manage', 'policy:manage'],
    };
    expect(allowedNavigation(NAVIGATION.administration, sysAdmin).length).toBe(9);
    expect(allowedNavigation(NAVIGATION.governance, sysAdmin).some((item) => item.to === '/admin')).toBe(true);

    const fullAdmin = {
      roles: ['ADMINISTRATOR'],
      permissions: [
        'system:administer',
        'user:manage',
        'role:manage',
        'policy:manage',
        'donor-identity:reveal',
        'recognition:moderate',
        'badge-tier:manage',
      ],
    };
    expect(
      allowedNavigation(NAVIGATION.administration, fullAdmin).some(
        (item) => item.to === '/admin/donor-identity'
      )
    ).toBe(true);
    expect(
      allowedNavigation(NAVIGATION.governance, fullAdmin).some(
        (item) => item.to === '/committee/recognition'
      )
    ).toBe(true);
  });

  it('keeps all auditor and forensic links exclusively in the auditor sidebar and out of the committee sidebar', () => {
    const committeeMember = {
      roles: ['COMMITTEE_MEMBER'],
      permissions: ['case:read', 'case:decide', 'application:review', 'application:approve', 'vetting:execute'],
    };
    const committeeLinks = allowedNavigation(NAVIGATION.governance, committeeMember).map((item) => item.to);
    expect(committeeLinks).toContain('/committee');
    expect(committeeLinks).toContain('/committee/review');
    expect(committeeLinks).toContain('/committee/reports');
    expect(committeeLinks.some((to) => to.startsWith('/committee/cases'))).toBe(false);
    expect(committeeLinks.some((to) => to.startsWith('/auditor'))).toBe(false);
    expect(NAVIGATION.student.some((item) => item.to.startsWith('/student/goods'))).toBe(false);
    expect(allowedNavigation(NAVIGATION.auditor, committeeMember)).toEqual([]);

    // Even with full auditor permissions, the committee sidebar never lists /auditor routes
    const auditor = {
      roles: ['AUDITOR'],
      permissions: ['evidence:read', 'audit:read', 'forensics:read', 'forensics:investigate', 'alert:read', 'report:read', 'report:generate', 'rules:manage'],
    };
    expect(NAVIGATION.governance.some((item) => item.to.startsWith('/auditor'))).toBe(false);
    expect(allowedNavigation(NAVIGATION.auditor, auditor).map((item) => item.to)).toEqual([
      '/auditor',
      '/auditor/anomalies',
      '/auditor/fund-flow-dag',
      '/auditor/forensic-rules',
      '/auditor/money',
      '/auditor/goods',
      '/auditor/blockchain',
      '/auditor/quarterly-reports',
    ]);
  });
});
