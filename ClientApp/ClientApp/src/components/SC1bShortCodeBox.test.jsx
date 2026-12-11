// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import POSMenu from './POSMenu';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// SC1b: Short code box on the POS.
const MENU = [
  { id: 1, name: 'Cheese Paneer Dosa', price: 150, category: 'Dosa', isVeg: true, isFavorite: false, shortCode: 'CPD', variants: [], addOns: [] },
  { id: 2, name: 'Masala Dosa', price: 100, category: 'Dosa', isVeg: true, isFavorite: false, shortCode: '12', variants: [], addOns: [] },
  {
    id: 3, name: 'Pizza', price: 250, category: 'Mains', isVeg: true, isFavorite: false, shortCode: 'PZ',
    variants: [{ id: 51, name: 'Regular', price: 250, isAvailable: true }, { id: 52, name: 'Large', price: 350, isAvailable: true }], addOns: [],
  },
  { id: 4, name: 'Plain Rice', price: 80, category: 'Sides', isVeg: true, isFavorite: false, shortCode: null, variants: [], addOns: [] },
];

function stubPosApi(menu = MENU) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/menuitems') return { ok: true, json: async () => menu };
    if (url === '/api/tables') return { ok: true, json: async () => [] };
    if (url === '/api/store/settings') return { ok: true, json: async () => ({ defaultOrderType: 'Takeaway', simpleCounter: true }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

function renderPos() {
  return render(<MemoryRouter><I18nProvider><ToastProvider><POSMenu /></ToastProvider></I18nProvider></MemoryRouter>);
}

const codeBox = () => screen.findByLabelText('Short code', {}, { timeout: 5000 });
const enter = (box, value) => {
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' });
};
const lineNames = (container) => Array.from(container.querySelectorAll('.pos-line-name')).map((el) => el.textContent);
const quantities = (container) => Array.from(container.querySelectorAll('.pos-qty')).map((el) => el.textContent);

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('POS short code box (SC1b)', () => {
  it('adds the dish on Enter, clears the box and keeps the focus', async () => {
    stubPosApi();
    const { container } = renderPos();
    const box = await codeBox();
    box.focus();
    enter(box, 'cpd');
    expect(lineNames(container)).toEqual(['Cheese Paneer Dosa']);
    expect(quantities(container)).toEqual(['1']);
    expect(box).toHaveValue('');
    expect(document.activeElement).toBe(box);

    enter(box, '12');
    expect(lineNames(container)).toEqual(['Cheese Paneer Dosa', 'Masala Dosa']);
  });

  it('3*12 adds three of the dish', async () => {
    stubPosApi();
    const { container } = renderPos();
    const box = await codeBox();
    enter(box, '3*12');
    expect(lineNames(container)).toEqual(['Masala Dosa']);
    expect(quantities(container)).toEqual(['3']);
  });

  it.each(['0*12', '100*12'])('refuses the quantity in %s and adds nothing', async (value) => {
    stubPosApi();
    const { container } = renderPos();
    const box = await codeBox();
    enter(box, value);
    expect(screen.getByText('Quantity must be 1 to 99.')).toBeInTheDocument();
    expect(lineNames(container)).toEqual([]);
  });

  it('shows a message for an unknown code and adds nothing', async () => {
    stubPosApi();
    const { container } = renderPos();
    const box = await codeBox();
    enter(box, 'xyz');
    expect(screen.getByText('No dish with code XYZ')).toBeInTheDocument();
    expect(lineNames(container)).toEqual([]);
    expect(box).toHaveValue('xyz');
  });

  it('opens the size dialog for a dish with sizes, as a tap does', async () => {
    stubPosApi();
    const { container } = renderPos();
    const box = await codeBox();
    enter(box, 'pz');
    expect(screen.getByRole('dialog', { name: 'Pizza' })).toBeInTheDocument();
    expect(lineNames(container)).toEqual([]);
  });

  it('hides the box when no dish has a code', async () => {
    stubPosApi(MENU.map((m) => ({ ...m, shortCode: null })));
    const { container } = renderPos();
    await screen.findByRole('button', { name: 'Add Plain Rice' }, { timeout: 5000 });
    expect(screen.queryByLabelText('Short code')).not.toBeInTheDocument();
    expect(container.querySelectorAll('.pos-item-code')).toHaveLength(0);
  });

  it('search finds a dish by its exact code and the tile shows the code', async () => {
    stubPosApi();
    const { container } = renderPos();
    await codeBox();
    expect(container.querySelectorAll('.pos-item-code')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Search menu'), { target: { value: '12' } });
    const names = Array.from(container.querySelectorAll('.pos-item .pos-item-name')).map((el) => el.textContent);
    expect(names).toEqual(['Masala Dosa']);
    expect(container.querySelector('.pos-item .pos-item-code')).toHaveTextContent('12');
  });
});
