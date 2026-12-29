// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import NavGroup from '../ui/NavGroup.jsx';
import WhereLabel from '../ui/WhereLabel.jsx';
import PrinterStatusChip from '../print/PrinterStatusChip.jsx';

beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ required: false }) }))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.AioDb; delete window.AioPrinter; localStorage.clear(); });
const show = (element) => render(<MemoryRouter>{element}</MemoryRouter>);
const ITEMS = [{ to: '/orders', label: 'Orders' }, { to: '/day-close', label: 'Day close' }, { to: '/printer', label: 'Printer' }];

describe('screens in the offline app', () => {
  it('the menu has only the pages that the phone can answer', () => {
    window.AioDb = {};
    show(<NavGroup label="Orders" items={ITEMS} />);
    screen.getByRole('button', { name: 'Orders' }).click();
    return screen.findByRole('link', { name: 'Printer' }).then(() => expect(screen.queryByRole('link', { name: 'Day close' })).toBeNull());
  });

  it('elsewhere the menu stays as it was', () => {
    show(<NavGroup label="Orders" items={ITEMS} />);
    screen.getByRole('button', { name: 'Orders' }).click();
    return screen.findByRole('link', { name: 'Day close' });
  });

  it('it says that this is the phone, without asking anybody', () => {
    window.AioDb = {};
    show(<WhereLabel />);
    expect(screen.getByTestId('pos-where')).toHaveTextContent('On this phone');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('a printer that was never chosen has not failed', () => {
    window.AioPrinter = { print: () => 'ok', listPaired: () => '[]' };
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'app' }));
    localStorage.setItem('pos.printer.lastOk', 'false');
    show(<PrinterStatusChip />);
    expect(screen.getByRole('button')).toHaveTextContent(/^Choose a printer$/);
    cleanup();
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'app', appPrinter: 'AA:BB' }));
    show(<PrinterStatusChip />);
    expect(screen.getByRole('button')).toHaveTextContent('Print failed');
  });
});
