// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from './ToastContext';
import BillDialog from '../components/BillDialog';
import BillOffers from '../components/BillOffers';
import HeldOrdersDialog from '../components/HeldOrdersDialog';
import ShortcutHelpDialog from '../components/ShortcutHelpDialog';
import { billKeyAction } from '../components/dialogKeys';
import ConfirmDialog from './ConfirmDialog';
import DialogHeader from './DialogHeader';
import FormDialog from './FormDialog';
import { firstControl, firstField, watchWindows } from './windowFocus';

vi.mock('../CapabilityContext', async (load) => ({ ...(await load()), useCapabilities: () => ({ has: () => true }) }));
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { roles: ['cashier'] } }) }));

let stop;
afterEach(() => {
  cleanup();
  stop?.();
  stop = null;
  vi.unstubAllGlobals();
});
const start = () => { stop = watchWindows(document); };
const box = (html) => {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el;
};
function Win({ children, ...more }) {
  return <div className="pos-dialog" role="dialog" aria-modal="true" aria-label="W" {...more}><DialogHeader id="w" title="W" onClose={() => {}} />{children}</div>;
}
const show = (ui) => render(<I18nProvider initialLang="en"><ToastProvider>{ui}</ToastProvider></I18nProvider>);

describe('FOCUS1 which control comes first', () => {
  it('a box before a button, the chosen round button, never the X, Cancel or a red button', () => {
    expect(firstControl(box('<button id="a">A</button><input id="b">')).id).toBe('b');
    expect(firstControl(box('<input disabled><input readonly><input type="hidden"><select id="s"></select>')).id).toBe('s');
    expect(firstField(box('<input type="radio" name="r" id="r1"><input type="radio" name="r" id="r2" checked>')).id).toBe('r2');
    const exits = '<div class="pos-dialog-header"><button>x</button></div><button class="btn-danger">Delete</button><div class="pos-dialog-actions"><button class="btn-outline-secondary">Close</button></div>';
    expect(firstControl(box(exits))).toBeNull();
    expect(firstControl(box(`${exits}<button id="go">Go</button>`)).id).toBe('go');
    expect(firstControl(box('<input id="one"><input id="two" data-first="">')).id).toBe('two');
  });
});

describe('FOCUS1 a window that opens', () => {
  it('has the cursor in its first box, with a ring that goes away with the cursor', async () => {
    start();
    show(<Win><button type="button">Before</button><input aria-label="Name" /><input aria-label="Two" /></Win>);
    const name = screen.getByLabelText('Name');
    await waitFor(() => expect(name).toHaveFocus());
    expect(name).toHaveAttribute('data-start-here');
    act(() => screen.getByLabelText('Two').focus());
    expect(name).not.toHaveAttribute('data-start-here');
  });

  it('waits for content that loads later, but not when somebody has pressed something in the window', async () => {
    start();
    const Late = () => {
      const [ready, setReady] = useState(false);
      return <><button type="button" onClick={() => setReady(true)}>load</button><Win>{ready ? <input aria-label="Late" /> : <p>Loading</p>}</Win></>;
    };
    const first = show(<Late />);
    fireEvent.click(screen.getByText('load'));
    await waitFor(() => expect(screen.getByLabelText('Late')).toHaveFocus());
    first.unmount();
    show(<Late />);
    await act(async () => {});
    fireEvent.pointerDown(screen.getByText('Loading'));
    fireEvent.click(screen.getByText('load'));
    await act(async () => {});
    expect(screen.getByLabelText('Late')).not.toHaveFocus();
  });

  it('leaves the cursor of a window that has set it itself, and of a window that asks before deleting', async () => {
    start();
    const own = show(<Win><input aria-label="One" /><input aria-label="Mine" autoFocus /></Win>);
    await act(async () => {});
    expect(screen.getByLabelText('Mine')).toHaveFocus();
    own.unmount();
    show(<ConfirmDialog open title="Delete?" danger confirmLabel="Delete" onConfirm={() => {}} onCancel={() => {}} />);
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('the upper one of two windows gets the cursor', async () => {
    start();
    show(<><Win><input aria-label="Under" /></Win><Win><input aria-label="Over" /></Win></>);
    await waitFor(() => expect(screen.getByLabelText('Over')).toHaveFocus());
  });

  it('on a phone or tablet the keyboard does not jump up: the window has the cursor, a tick box may have it', async () => {
    vi.stubGlobal('matchMedia', (q) => ({ matches: q.includes('coarse') }));
    start();
    const typed = show(<Win><input aria-label="Name" /></Win>);
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
    typed.unmount();
    show(<Win><input type="checkbox" aria-label="Tick" /></Win>);
    await waitFor(() => expect(screen.getByLabelText('Tick')).toHaveFocus());
  });

  it('the Enter that opened the window and is still held down presses nothing in it', async () => {
    start();
    const pressed = vi.fn();
    show(<Win><button type="button" onKeyDown={pressed}>Go</button></Win>);
    const go = screen.getByText('Go');
    await waitFor(() => expect(go).toHaveFocus());
    expect(fireEvent.keyDown(go, { key: 'Enter', repeat: true })).toBe(false);
    expect(pressed).not.toHaveBeenCalled();
    fireEvent.keyUp(go, { key: 'Enter' });
    expect(fireEvent.keyDown(go, { key: 'Enter' })).toBe(true);
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('a form: the first box; only round buttons: the chosen one; no box: the form, so Enter saves', async () => {
    start();
    const form = (children) => <FormDialog open title="F" submitLabel="Save" onSubmit={() => {}} onCancel={() => {}}>{children}</FormDialog>;
    const a = show(form(<><input type="checkbox" aria-label="Tick" /><input aria-label="Text" /></>));
    expect(screen.getByLabelText('Text')).toHaveFocus();
    a.unmount();
    const b = show(form(<><input type="radio" name="q" aria-label="No" /><input type="radio" name="q" aria-label="Yes" defaultChecked /></>));
    expect(screen.getByLabelText('Yes')).toHaveFocus();
    b.unmount();
    show(form(<button type="button">Inside</button>));
    await act(async () => {});
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('held orders start on Resume, the list of keys on the window itself', async () => {
    start();
    const held = { id: 'h', heldAt: '2026-12-27T10:00:00Z', orderType: 'Takeaway', lines: [], cart: [], customerName: 'Ravi' };
    const a = show(<HeldOrdersDialog open list={[held]} onResume={() => {}} onRemove={() => {}} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Resume/ })).toHaveFocus());
    a.unmount();
    show(<ShortcutHelpDialog open keys={[['F1', 'keys.title']]} hints onHints={() => {}} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
  });
});

describe('FOCUS1 the bill window', () => {
  const el = (id, value = '') => Object.assign(document.createElement('input'), { id, value });
  it('Enter makes the bill from the coupon box and the charges; a typed code is checked instead', () => {
    expect(billKeyAction({ key: 'Enter', target: el('bill-coupon') })).toBe('main');
    expect(billKeyAction({ key: 'Enter', target: el('bill-coupon', 'DIWALI') })).toBeNull();
    for (const id of ['bill-packing', 'bill-delivery', 'bill-discount-reason']) expect(billKeyAction({ key: 'Enter', target: el(id) })).toBe('main');
    expect(billKeyAction({ key: 'c', target: el('bill-coupon') })).toBeNull();
    expect(billKeyAction({ key: 'u', target: el('bill-tendered') })).toBe('upi');
    expect(billKeyAction({ key: '5', target: el('bill-tendered') })).toBeNull();
    expect(billKeyAction({ key: 'u', target: el('bill-amount') })).toBeNull();
  });

  it('an empty coupon box shows no error on Enter', () => {
    show(<BillOffers orderId={3} showCoupon onCoupon={() => {}} onGroupOn={() => {}} />);
    fireEvent.keyDown(screen.getByLabelText('Coupon code'), { key: 'Enter' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Coupon code first, Enter makes the bill, then Cash received; held Enter does not record the payment', async () => {
    const BILL = { id: 7, orderId: 3, invoiceNumber: 'A/1', status: 'Unpaid', total: 105, discount: 0, amountPaid: 0, amountDue: 105, version: 1, payments: [] };
    const posts = [];
    vi.stubGlobal('fetch', vi.fn(async (url, o) => {
      if (o?.method === 'POST') posts.push(url);
      if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ upiReady: false }) };
      if (url === '/api/orders/3/bill' && o?.method === 'POST') return { ok: true, status: 201, json: async () => BILL };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    start();
    show(<BillDialog orderId={3} onClose={() => {}} />);
    const coupon = await screen.findByLabelText('Coupon code', {}, { timeout: 5000 });
    await waitFor(() => expect(coupon).toHaveFocus());
    fireEvent.keyDown(coupon, { key: 'Enter' });
    await waitFor(() => expect(document.getElementById('bill-tendered')).toHaveFocus());
    expect(posts).toEqual(['/api/orders/3/bill']);
    fireEvent.keyDown(document.activeElement, { key: 'Enter', repeat: true });
    await act(async () => {});
    expect(posts).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'UPI' }));
    expect(posts).toHaveLength(1);
  });
});
