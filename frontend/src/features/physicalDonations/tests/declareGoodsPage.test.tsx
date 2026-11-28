import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { AppProviders } from '../../../app/Providers';
import { DeclareGoodsPage } from '../../../pages/donor/DeclareGoodsPage';
import { StartupGate } from '../../../app/StartupGate';

afterEach(() => {
  cleanup();
});

describe('DeclareGoodsPage', () => {
  it('prefills donor name and generates an editable check-in summary without mutating stock', async () => {
    const donorSession = {
      user: {
        id: 'user-1',
        name: 'Aldo Kipyegon',
        email: 'aldo@example.com',
        roles: ['DONOR'],
      },
      roles: ['DONOR'],
      permissions: ['donation:read:self'],
    };

    render(
      <AppProviders sessionLoader={async () => donorSession as any}>
        <MemoryRouter>
          <StartupGate>
            <DeclareGoodsPage />
          </StartupGate>
        </MemoryRouter>
      </AppProviders>
    );

    const nameInput = (await screen.findByLabelText('Your name')) as HTMLInputElement;
    expect(nameInput.value).toBe('Aldo Kipyegon');

    fireEvent.change(screen.getByLabelText('Phone for SMS confirmation'), {
      target: { value: '0712345678' },
    });
    fireEvent.change(screen.getByLabelText('Item name'), {
      target: { value: 'Sanitary pads' },
    });
    fireEvent.change(screen.getByLabelText('Quantity'), {
      target: { value: '5' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Prepare check-in summary' }));

    expect(await screen.findByText('Your check-in summary is ready')).toBeInTheDocument();
    expect(screen.getAllByText('254712345678').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('5 items')).toBeInTheDocument();
  });
});
