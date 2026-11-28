import { describe, expect, it, vi } from 'vitest';
import { createVettingPolicyService, DEFAULT_VETTING_POLICY } from '../../src/modules/vetting/vettingPolicy.service.js';

describe('vettingPolicyService', () => {
  it('lists vetting policy versions for authorized readers and blocks unpermitted callers', async () => {
    const listPolicies = vi.fn(async () => [{ id: 'p-1', version: 'need-index-v1', active: true }]);
    const service = createVettingPolicyService({
      activePolicy: vi.fn(),
      listPolicies,
      createPolicy: vi.fn(),
    });

    await expect(service.list({ user: { id: 'u-1' }, permissions: [] })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    const result = await service.list({
      user: { id: 'u-2' },
      permissions: ['vetting-policy:manage'],
    });
    expect(result).toHaveLength(1);
    expect(listPolicies).toHaveBeenCalledTimes(1);
  });

  it('maps duplicate policy version errors (P2002) to ConflictError', async () => {
    const duplicate = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
    const service = createVettingPolicyService({
      activePolicy: vi.fn(),
      listPolicies: vi.fn(),
      createPolicy: vi.fn(async () => {
        throw duplicate;
      }),
    });

    await expect(
      service.create(
        { user: { id: 'u-2' }, permissions: ['vetting-policy:manage'] },
        {
          version: 'need-index-v1',
          name: 'Need Index Policy v1',
          configuration: DEFAULT_VETTING_POLICY,
        }
      )
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 });
  });
});
