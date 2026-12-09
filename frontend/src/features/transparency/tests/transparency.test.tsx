import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTransparencyApi } from '../services/transparency.api';
import { PublicDonationsLedger } from '../components/PublicDonationsLedger';

afterEach(cleanup);

describe('public transparency API', () => {
  it('uses the public, sanitised dashboard endpoint', async () => {
    const client = { get: vi.fn().mockResolvedValue({ dashboard: {} }) };
    const api = createTransparencyApi(client);
    await api.dashboard();
    expect(client.get).toHaveBeenCalledWith('/public/transparency/dashboard');
  });
});

describe('PublicDonationsLedger', () => {
  const donations = [
    {
      reference: 'MNY-93C9FBC0',
      donorDisplay: 'Wise-Flame-5301',
      displayMode: 'ALIAS',
      tier: 'SILVER',
      category: 'MONEY',
      channel: 'MPESA_STK',
      amount: 10,
      currency: 'KES',
      summary: 'KES 10',
      status: 'RECONCILED',
      donatedAt: '2026-12-09T06:10:00.000Z',
    },
    {
      reference: 'PHY-7F78CBE7',
      donorDisplay: 'Radiant-Weaver-7761',
      displayMode: 'ALIAS',
      tier: 'SILVER',
      category: 'GOODS',
      channel: 'PHYSICAL_DESK',
      amount: null,
      currency: 'KES',
      summary: '1 packet Maize flour',
      status: 'ACCEPTED',
      donatedAt: '2026-12-09T06:04:43.125Z',
    },
    {
      reference: 'MNY-D6C548A2',
      donorDisplay: 'Radiant-Weaver-7761',
      displayMode: 'ALIAS',
      tier: 'SILVER',
      category: 'MONEY',
      channel: 'MPESA_STK',
      amount: 500,
      currency: 'KES',
      summary: 'KES 500',
      status: 'RECONCILED',
      donatedAt: '2026-12-09T05:56:48.844Z',
    },
    {
      reference: 'MNY-CF77C63C',
      donorDisplay: 'Radiant-Weaver-7761',
      displayMode: 'ALIAS',
      tier: 'SILVER',
      category: 'MONEY',
      channel: 'MPESA_STK',
      amount: 14,
      currency: 'KES',
      summary: 'KES 14',
      status: 'RECONCILED',
      donatedAt: '2026-12-09T04:39:54.232Z',
    },
    {
      reference: 'MNY-2222BBBB',
      donorDisplay: 'Anonymous donor',
      displayMode: 'ANONYMOUS',
      tier: null,
      category: 'MONEY',
      channel: 'MPESA_STK',
      amount: 1000,
      currency: 'KES',
      summary: 'KES 1,000',
      status: 'RECONCILED',
      donatedAt: '2026-12-09T06:00:00.000Z',
    },
    {
      reference: 'PHY-3333CCCC',
      donorDisplay: 'Aldo Kipyegon',
      displayMode: 'REAL_NAME',
      tier: null,
      category: 'GOODS',
      channel: 'PHYSICAL_DESK',
      amount: null,
      currency: 'KES',
      summary: '2 bars Soap',
      status: 'ACCEPTED',
      donatedAt: '2026-12-09T06:01:00.000Z',
    },
  ];

  it('collapses multiple donations by the same donor into a dropdown and expands on click', () => {
    render(<PublicDonationsLedger donations={donations} />);

    // Single-donation donor shows directly with its reference
    expect(screen.getByText('Wise-Flame-5301')).toBeTruthy();
    expect(screen.getByText('MNY-93C9FBC0')).toBeTruthy();

    // Multi-donation donor (3 donations) starts collapsed under one summary row
    expect(screen.getByText('Radiant-Weaver-7761')).toBeTruthy();
    expect(screen.getByRole('button', { name: '3 donations' })).toBeTruthy();
    expect(screen.getByText('KES 514 + 1 goods donation')).toBeTruthy();
    expect(screen.queryByText('PHY-7F78CBE7')).toBeNull();
    expect(screen.queryByText('MNY-D6C548A2')).toBeNull();

    // Expanding reveals all individual donations
    fireEvent.click(screen.getByRole('button', { name: '3 donations' }));
    expect(screen.getByText('PHY-7F78CBE7')).toBeTruthy();
    expect(screen.getByText('1 packet Maize flour')).toBeTruthy();
    expect(screen.getByText('MNY-D6C548A2')).toBeTruthy();
    expect(screen.getByText('MNY-CF77C63C')).toBeTruthy();

    // Collapsing hides them again
    fireEvent.click(screen.getByRole('button', { name: 'Hide 3 donations' }));
    expect(screen.queryByText('PHY-7F78CBE7')).toBeNull();
  });

  it('filters donations by privacy mode', () => {
    render(<PublicDonationsLedger donations={donations} />);

    fireEvent.click(screen.getByRole('button', { name: 'Anonymous (1)' }));
    expect(screen.getByText('Anonymous donor')).toBeTruthy();
    expect(screen.queryByText('Radiant-Weaver-7761')).toBeNull();
    expect(screen.queryByText('Aldo Kipyegon')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Named (1)' }));
    expect(screen.getByText('Aldo Kipyegon')).toBeTruthy();
    expect(screen.queryByText('Anonymous donor')).toBeNull();
  });
});
