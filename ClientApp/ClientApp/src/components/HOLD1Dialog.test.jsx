// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import HeldOrdersDialog from './HeldOrdersDialog';
import POSMenu from './POSMenu';
import { MAX_HELD, heldKey, holdOrder } from './heldOrders';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const SETTINGS = {
  timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: true, takeawayEnabled: true, defaultOrderType: 'Takeaway',
  takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true,
};
const TEA = { id: 7, name: 'Tea', price: 20, category: 'Drinks', isVeg: true, isAvailable: true, variants: [], addOns: [] };
const SAMOSA = { id: 8, name: 'Samosa', price: 15, category: 'Snacks', isVeg: true, isAvailable: true, variants: [], addOns: [] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

function stubPosApi(items = [TEA, SAMOSA]) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'c@test.local', tenantId: 1, outletId: 1, roles: ['cashier'] }) };
    if (url === '/api/menuitems') return { ok: true, json: async () => items };
    if (url === '/api/tables') return { ok: true, json: async () => [{ id: 1, tableNumber: 'T1', status: 'Free' }] };
    if (url === '/api/store/settings') return { ok: true, json: async () => SETTINGS };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ upiReady: false }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

function renderPos() {
  return render(
    <MemoryRouter initialEntries={['/pos']}>
      <I18nProvider>
        <AuthProvider>
          <ToastProvider><POSMenu /></ToastProvider>
        </AuthProvider>
      </I18nProvider>
    </MemoryRouter>,
  );
}

describe('HOLD1 dialog and POS screen flow', () => {
  it('renders empty state, dine-in table, delivery name, takeaway phone and actions in HeldOrdersDialog', () => {
    const onResume = vi.fn();
    const onRemove = vi.fn();
    const onClose = vi.fn();
    const wrap = (ui) => <I18nProvider>{ui}</I18nProvider>;

    const { rerender, container } = render(wrap(<HeldOrdersDialog open={false} list={[]} onResume={onResume} onRemove={onRemove} onClose={onClose} />));
    expect(container.firstChild).toBeNull();

    rerender(wrap(<HeldOrdersDialog open list={[]} onResume={onResume} onRemove={onRemove} onClose={onClose} />));
    expect(screen.getByText('No held orders.')).toBeInTheDocument();

    const list = [
      { id: '1', heldAt: '2026-12-14T10:00:00Z', orderType: 'DineIn', table: '1', lines: [{ price: 20, quantity: 2 }] },
      { id: '2', heldAt: '2026-12-14T10:05:00Z', orderType: 'Delivery', table: '', customerName: 'Asha', lines: [{ price: 15, quantity: 1 }] },
      { id: '3', heldAt: '2026-12-14T10:10:00Z', orderType: 'Takeaway', table: '', customerPhone: '9825012345', lines: [{ price: 10, quantity: 1 }] },
    ];
    rerender(wrap(<HeldOrdersDialog open list={list} tables={[{ id: 1, tableNumber: 'T1' }]} onResume={onResume} onRemove={onRemove} onClose={onClose} />));
    const items = screen.getAllByTestId('held-order');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('9825012345');
    expect(items[1]).toHaveTextContent('Asha');
    expect(items[2]).toHaveTextContent('T1');

    fireEvent.click(within(items[1]).getByRole('button', { name: 'Resume' }));
    expect(onResume).toHaveBeenCalledWith(list[1]);
    fireEvent.click(within(items[1]).getByRole('button', { name: 'Remove' }));
    expect(onRemove).toHaveBeenCalledWith(list[1]);
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(document.querySelector('.pos-overlay'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('holds with F7 or Hold button, resumes while holding current cart, removes, and shows errors', async () => {
    stubPosApi();
    renderPos();
    await screen.findByRole('button', { name: 'Add Tea' });

    fireEvent.click(screen.getByRole('button', { name: 'Add Tea' }));
    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Ravi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hold' }));
    expect(await screen.findByText('Order put on hold.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Held (1)' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add Samosa' }));
    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Meera' } });
    fireEvent.keyDown(document.body, { key: 'F7' });
    expect(await screen.findByRole('button', { name: 'Held (2)' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add Tea' }));
    fireEvent.click(screen.getByRole('button', { name: 'Held (2)' }));
    const dialog = screen.getByRole('dialog', { name: 'Held orders' });
    const rows = within(dialog).getAllByTestId('held-order');
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Resume' }));
    expect(await screen.findByText('Held order is back.')).toBeInTheDocument();
    expect(screen.getByLabelText('Customer name')).toHaveValue('Ravi');

    fireEvent.click(screen.getByRole('button', { name: 'Held (2)' }));
    const rowsAfter = within(screen.getByRole('dialog', { name: 'Held orders' })).getAllByTestId('held-order');
    fireEvent.click(within(rowsAfter[0]).getByRole('button', { name: 'Remove' }));
    expect(within(screen.getByRole('dialog', { name: 'Held orders' })).getAllByTestId('held-order')).toHaveLength(1);
    fireEvent.click(document.querySelector('.pos-overlay'));

    const key = heldKey({ tenantId: 1, outletId: 1 });
    for (let n = 0; n < MAX_HELD; n++) holdOrder(key, { cart: [{ id: 8, name: 'Samosa', price: 15, quantity: 1 }], orderType: 'Takeaway' }, [SAMOSA]);
    cleanup();
    stubPosApi([TEA]);
    renderPos();
    await screen.findByRole('button', { name: 'Add Tea' });
    fireEvent.click(screen.getByRole('button', { name: 'Add Tea' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hold' }));
    expect(await screen.findByText(/You can hold at most 20 orders/)).toBeInTheDocument();

    localStorage.clear();
    holdOrder(key, { cart: [{ id: 8, name: 'Samosa', price: 15, quantity: 1 }], orderType: 'Takeaway' }, [SAMOSA]);
    cleanup();
    stubPosApi([{ ...TEA, isAvailable: true }]);
    renderPos();
    await screen.findByRole('button', { name: 'Add Tea' });
    fireEvent.click(await screen.findByRole('button', { name: 'Held (1)' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Held orders' })).getByRole('button', { name: 'Resume' }));
    expect(await screen.findByText('Not added, no longer on the menu: Samosa')).toBeInTheDocument();

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    fireEvent.click(screen.getByRole('button', { name: 'Add Tea' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hold' }));
    expect(await screen.findByText('This device could not save the held order.')).toBeInTheDocument();
  });
});
