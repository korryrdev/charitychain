import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssistanceApplicationPage } from '../../../pages/student/AssistanceApplicationPage';
import { validateApplication } from '../validation/application.schema';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const baseStudentRecord = {
  student: {
    id: 'student-1',
    registrationNumber: 'CT206/204483/24',
    fullName: 'Aldo Kipyegon',
    programme: 'BSc. in Computer Security and Forensics (BCSF)',
    school: 'School of Computing and Informatics',
    yearOfStudy: 3,
    academicStatus: 'ACTIVE',
  },
  activeSemester: {
    code: '2026-2027-S1',
    name: 'Semester 1',
    academicYear: '2026/2027',
    active: true,
  },
  financialRecords: [],
  payments: [],
  aidRecords: [],
  financeBlocks: [],
  assistanceHistory: [],
};

function renderApplicationPage() {
  return render(
    <MemoryRouter initialEntries={['/student/apply']}>
      <Routes>
        <Route path="/student/apply" element={<AssistanceApplicationPage />} />
        <Route
          path="/student/applications/:applicationId"
          element={<div>Application detail view</div>}
        />
      </Routes>
    </MemoryRouter>
  );
}

describe('assistance application validation', () => {
  it('does not allow tuition requests to exceed the verified outstanding balance', () => {
    expect(
      validateApplication(
        {
          type: 'TUITION',
          requestedAmount: '5000',
          reason: 'I need urgent fee assistance for the current semester.',
        },
        { outstandingBalance: '4000' }
      ).requestedAmount
    ).toContain('cannot exceed');
  });

  it('accepts a supported upkeep request within the policy cap', () => {
    expect(
      validateApplication({
        type: 'UPKEEP',
        requestedAmount: '12000',
        reason: 'I need short-term upkeep support while I complete the current semester.',
      })
    ).toEqual({});
  });

  it('supports tuition cap up to KES 150,000 when no synced fee statement exists', () => {
    expect(
      validateApplication({
        type: 'TUITION',
        requestedAmount: '150000',
        reason: 'My guardian lost seasonal farm income before semester fee clearance.',
      })
    ).toEqual({});

    expect(
      validateApplication({
        type: 'TUITION',
        requestedAmount: '150001',
        reason: 'My guardian lost seasonal farm income before semester fee clearance.',
      }).requestedAmount
    ).toContain('150,000');
  });

  it('validates physical goods applications using selected catalog items rather than cash amounts', () => {
    expect(
      validateApplication({
        type: 'GOODS',
        requestedAmount: '',
        requestedItems: [],
        reason: 'I need basic food and hygiene supplies to finish the semester.',
      }).requestedItems
    ).toContain('Select at least one physical item');

    expect(
      validateApplication({
        type: 'GOODS',
        requestedAmount: '',
        requestedItems: [{ itemId: 'item-maize', quantity: 2 }],
        reason: 'I need basic food and hygiene supplies to finish the semester.',
      })
    ).toEqual({});
  });
});

describe('AssistanceApplicationPage submission and accessibility', () => {
  const sampleGoodsCatalog = [
    {
      id: 'item-maize',
      code: 'CATALOG-MAIZE-FLOUR',
      name: 'Maize flour',
      unit: 'packet',
      category: { code: 'FOOD_DRINK', name: 'Food & drinks' },
      availableQuantity: 8,
    },
    {
      id: 'item-tissue',
      code: 'ITEM-TISSUE',
      name: 'Tissue',
      unit: 'pack',
      category: { code: 'HYGIENE', name: 'Hygiene & toiletries' },
      availableQuantity: 0,
    },
  ];

  it('shows accessible validation errors, focuses the first invalid field, and submits even without a synced financial record', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/university-records/me')) {
        return jsonResponse({ record: baseStudentRecord });
      }
      if (url.includes('/applications/mine')) {
        return jsonResponse({ items: [], total: 0 });
      }
      if (url.includes('/applications/goods-catalog')) {
        return jsonResponse({ items: sampleGoodsCatalog });
      }
      if (url.endsWith('/applications')) {
        return jsonResponse({ application: { id: 'app-123' } }, 201);
      }
      if (url.endsWith('/applications/app-123/submit')) {
        return jsonResponse({ application: { id: 'app-123', status: 'MANUAL_REVIEW' } });
      }
      return jsonResponse({ error: { message: `Unexpected URL: ${url}` } }, 404);
    });

    renderApplicationPage();

    await screen.findByText(/Institutional fee statement not synced yet/i);

    const amountInput = screen.getByLabelText(/Requested amount \(KES\)/i) as HTMLInputElement;
    const reasonInput = screen.getByLabelText(/Why is support needed now\?/i) as HTMLTextAreaElement;
    const submitButton = screen.getByRole('button', { name: /Submit for committee review/i });

    expect(amountInput.getAttribute('aria-invalid')).toBe('false');
    expect(reasonInput.getAttribute('aria-invalid')).toBe('false');
    expect((submitButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.change(amountInput, { target: { value: '1000' } });
    fireEvent.change(reasonInput, { target: { value: 'too short' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(reasonInput.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(reasonInput);
    });
    expect(screen.getByText('Explain the request in at least 20 characters.')).toBeTruthy();

    fireEvent.change(reasonInput, {
      target: { value: 'Household medical costs disrupted my semester tuition savings.' },
    });

    await waitFor(() => {
      expect(reasonInput.getAttribute('aria-invalid')).toBe('false');
    });

    fireEvent.click(screen.getByRole('button', { name: /Submit for committee review/i }));

    await waitFor(() => {
      expect(screen.getByText('Application detail view')).toBeTruthy();
    });

    const postCalls = fetchMock.mock.calls.filter(
      ([, init]) => init?.method === 'POST'
    );
    expect(postCalls).toHaveLength(2);
    expect(JSON.parse(String(postCalls[0][1]?.body))).toEqual({
      type: 'TUITION',
      requestedAmount: 1000,
      reason: 'Household medical costs disrupted my semester tuition savings.',
      semesterCode: '2026-2027-S1',
    });
    expect(String(postCalls[1][0])).toContain('/applications/app-123/submit');
  });

  it('allows applying for configured physical goods with item quantities through the same committee review flow', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/university-records/me')) {
        return jsonResponse({ record: baseStudentRecord });
      }
      if (url.includes('/applications/mine')) {
        return jsonResponse({ items: [], total: 0 });
      }
      if (url.includes('/applications/goods-catalog')) {
        return jsonResponse({ items: sampleGoodsCatalog });
      }
      if (url.endsWith('/applications')) {
        return jsonResponse({ application: { id: 'app-goods-1' } }, 201);
      }
      if (url.endsWith('/applications/app-goods-1/submit')) {
        return jsonResponse({ application: { id: 'app-goods-1', status: 'SUBMITTED' } });
      }
      return jsonResponse({ error: { message: `Unexpected URL: ${url}` } }, 404);
    });

    renderApplicationPage();

    await screen.findByText(/Institutional fee statement not synced yet/i);

    fireEvent.click(screen.getByRole('radio', { name: /Physical goods/i }));

    expect(await screen.findByText('Maize flour')).toBeTruthy();
    expect(screen.getByText('8 in store')).toBeTruthy();
    expect(screen.queryByText('Tissue')).toBeNull();
    expect(screen.queryByText('On request')).toBeNull();

    const reasonInput = screen.getByLabelText(/Why is support needed now\?/i) as HTMLTextAreaElement;
    fireEvent.change(reasonInput, {
      target: { value: 'I need staple food supplies while awaiting semester bursary release.' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Submit for committee review/i }));
    expect(await screen.findByText(/Select at least one physical item/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox', { name: /Maize flour/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Maize flour quantity' }));

    fireEvent.click(screen.getByRole('button', { name: /Submit for committee review/i }));

    await waitFor(() => {
      expect(screen.getByText('Application detail view')).toBeTruthy();
    });

    const postCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(postCalls).toHaveLength(2);
    expect(JSON.parse(String(postCalls[0][1]?.body))).toEqual({
      type: 'GOODS',
      requestedItems: [{ itemId: 'item-maize', quantity: 2 }],
      reason: 'I need staple food supplies while awaiting semester bursary release.',
      semesterCode: '2026-2027-S1',
    });
    expect(String(postCalls[1][0])).toContain('/applications/app-goods-1/submit');
  });
});
