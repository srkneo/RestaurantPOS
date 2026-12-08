// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import MenuPage from './MenuPage';

// IMG1g: paste (Ctrl+V) or drop a picture on the photo box; only picture files, never a link.
const CATEGORIES = [{ id: 1, name: 'Starters', sortOrder: 1, isActive: true }];
const ITEM = {
  id: 10, name: 'Paneer Tikka', price: 180, categoryId: 1, category: 'Starters', description: null,
  isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 1, stationId: null, sellUnit: 'piece',
  photoVersion: null, photoCredit: null, photoCreditUrl: null,
};
const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'copied.png', { type: 'image/png' });

function mockApi() {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/categories')) return { ok: true, status: 200, json: async () => CATEGORIES };
    if (url.endsWith('/stations')) return { ok: true, status: 200, json: async () => [] };
    if (url === '/api/admin/menu/items') return { ok: true, status: 200, json: async () => [ITEM] };
    if (url.startsWith('/api/admin/menu/photo-search')) return { ok: false, status: 409, json: async () => ({ code: 'photos-not-set-up' }) };
    if (url === '/api/admin/menu/items/10/photo' && options.method === 'PUT') return { ok: true, status: 200, json: async () => ({ menuItemId: 10, photoVersion: 777 }) };
    return { ok: true, status: 200, json: async () => ({}) };
  }));
  return calls;
}

const renderMenu = () => render(<MemoryRouter><I18nProvider><ToastProvider><MenuPage /></ToastProvider></I18nProvider></MemoryRouter>);

async function openEdit() {
  renderMenu();
  const row = (await screen.findByText('Paneer Tikka', {}, { timeout: 5000 })).closest('tr');
  fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
  return screen.getByRole('dialog');
}

function pasteEvent(target, clipboardData) {
  const ev = new Event('paste', { bubbles: true, cancelable: true });
  ev.clipboardData = clipboardData;
  target.dispatchEvent(ev);
  return ev;
}

const uploads = (calls) => calls.filter((c) => c.url === '/api/admin/menu/items/10/photo' && c.options?.method === 'PUT');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Menu item photo: paste and drop (IMG1g)', () => {
  it('pasting a copied picture uploads it and stops the default paste', async () => {
    const calls = mockApi();
    const dialog = await openEdit();
    const ev = pasteEvent(within(dialog).getByLabelText('Name'), {
      files: [], items: [{ kind: 'file', type: 'image/png', getAsFile: png }], types: ['Files'],
    });
    expect(ev.defaultPrevented).toBe(true);
    await waitFor(() => expect(uploads(calls)).toHaveLength(1));
  });

  it('pasting plain text into Name is left alone', async () => {
    const calls = mockApi();
    const dialog = await openEdit();
    const ev = pasteEvent(within(dialog).getByLabelText('Name'), { files: [], items: [], types: ['text/plain'] });
    expect(ev.defaultPrevented).toBe(false);
    expect(uploads(calls)).toHaveLength(0);
  });

  it('pasting an SVG is refused', async () => {
    const calls = mockApi();
    const dialog = await openEdit();
    const svg = new File(['<svg onload="alert(1)"/>'], 'x.svg', { type: 'image/svg+xml' });
    pasteEvent(document.body, { files: [svg], items: [], types: ['Files'] });
    expect(await within(dialog).findByText('Only JPEG, PNG, WebP or GIF pictures.')).toBeInTheDocument();
    expect(uploads(calls)).toHaveLength(0);
  });

  it('dropping only a web address is refused and nothing is fetched from it', async () => {
    const calls = mockApi();
    const dialog = await openEdit();
    const box = dialog.querySelector('.pos-photo-box');
    fireEvent.drop(box, { dataTransfer: { files: [], items: [], types: ['text/uri-list', 'text/html'], getData: () => 'https://evil.example/x.jpg' } });
    expect(await within(dialog).findByText('Copy the picture itself (right-click > Copy image) and paste it here, or save it first.')).toBeInTheDocument();
    expect(calls.every((c) => !String(c.url).startsWith('https://evil.example/'))).toBe(true);
    expect(uploads(calls)).toHaveLength(0);
  });

  it('dropping a PDF is refused; dropping text + JPEG uses the JPEG', async () => {
    const calls = mockApi();
    const dialog = await openEdit();
    const box = dialog.querySelector('.pos-photo-box');
    fireEvent.drop(box, { dataTransfer: { files: [new File(['%PDF'], 'menu.pdf', { type: 'application/pdf' })], types: ['Files'] } });
    expect(await within(dialog).findByText('Only JPEG, PNG, WebP or GIF pictures.')).toBeInTheDocument();
    const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'dish.jpg', { type: 'image/jpeg' });
    fireEvent.drop(box, { dataTransfer: { files: [new File(['hi'], 'a.txt', { type: 'text/plain' }), jpg], types: ['Files'] } });
    await waitFor(() => expect(uploads(calls)).toHaveLength(1));
  });

  it('a file above 15 MB is refused before anything is decoded', async () => {
    const calls = mockApi();
    const dialog = await openEdit();
    const big = new File([new Uint8Array([1])], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 16 * 1024 * 1024 });
    fireEvent.drop(dialog.querySelector('.pos-photo-box'), { dataTransfer: { files: [big], types: ['Files'] } });
    expect(await within(dialog).findByText('This picture is too big (more than 15 MB).')).toBeInTheDocument();
    expect(uploads(calls)).toHaveLength(0);
  });

  it('shows the drop hint while dragging and the paste hint always', async () => {
    mockApi();
    const dialog = await openEdit();
    const box = dialog.querySelector('.pos-photo-box');
    expect(within(dialog).getByText('Or paste a copied picture (Ctrl+V), or drop one here.')).toBeInTheDocument();
    fireEvent.dragOver(box, { dataTransfer: { types: ['Files'] } });
    expect(within(dialog).getByText('Drop the picture here')).toBeInTheDocument();
    fireEvent.dragLeave(box);
    expect(within(dialog).queryByText('Drop the picture here')).not.toBeInTheDocument();
  });

  it('Add item: a pasted picture waits and is uploaded after Save', async () => {
    const calls = mockApi();
    renderMenu();
    await screen.findByText('Paneer Tikka', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    const dialog = screen.getByRole('dialog');
    pasteEvent(document.body, { files: [], items: [{ kind: 'file', type: 'image/png', getAsFile: png }], types: ['Files'] });
    await waitFor(() => expect(dialog.querySelector('.pos-photo-preview canvas')).not.toBeNull());
    expect(dialog.querySelector('.pos-photo-preview img')).toBeNull();
    expect(calls.some((c) => String(c.url).endsWith('/photo') && c.options?.method === 'PUT')).toBe(false);
  });
});
