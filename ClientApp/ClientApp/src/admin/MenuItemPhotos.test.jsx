// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import MenuPage from './MenuPage';
import POSMenu from '../components/POSMenu';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

const CATEGORIES = [{ id: 1, name: 'Starters', sortOrder: 1, isActive: true }];
const ITEM_PLAIN = {
  id: 10, name: 'Paneer Tikka', price: 180, categoryId: 1, category: 'Starters', description: null,
  isVeg: true, isAvailable: true, taxRate: 5, sortOrder: 1, stationId: null, sellUnit: 'piece',
  photoVersion: null, photoCredit: null, photoCreditUrl: null,
};
const ITEM_PIXABAY = {
  ...ITEM_PLAIN,
  photoVersion: 123456,
  photoCredit: 'AshaChef',
  photoCreditUrl: 'https://pixabay.com/photos/paneer-10/',
};

function renderMenu() {
  render(
    <MemoryRouter>
      <I18nProvider>
        <ToastProvider>
          <MenuPage />
        </ToastProvider>
      </I18nProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Menu item photos (IMG1c)', () => {
  it('uploads a photo from the edit dialog and removes it without a confirm pop-up', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      calls.push({ url, options });
      if (url.endsWith('/categories')) return { ok: true, status: 200, json: async () => CATEGORIES };
      if (url.endsWith('/stations')) return { ok: true, status: 200, json: async () => [] };
      if (url === '/api/admin/menu/items') return { ok: true, status: 200, json: async () => [ITEM_PLAIN] };
      if (url.startsWith('/api/admin/menu/photo-search?q=a')) return { ok: true, status: 400, json: async () => ({ message: 'short' }) };
      if (url === '/api/admin/menu/items/10/photo' && options.method === 'PUT') {
        return { ok: true, status: 200, json: async () => ({ menuItemId: 10, photoVersion: 987654 }) };
      }
      if (url === '/api/admin/menu/items/10/photo' && options.method === 'DELETE') {
        return { ok: true, status: 204, json: async () => ({}) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    }));

    renderMenu();
    const row = (await screen.findByText('Paneer Tikka', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));

    const dialog = screen.getByRole('dialog');
    const fileInput = within(dialog).getByLabelText('Upload photo');
    const sample = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'paneer.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [sample] } });

    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/menu/items/10/photo' && c.options?.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.url === '/api/admin/menu/items/10/photo' && c.options?.method === 'PUT');
    expect(put.options.body).toBeInstanceOf(FormData);
    expect(put.options.body.get('file')).toBeTruthy();

    const removeBtn = await within(dialog).findByRole('button', { name: 'Remove photo' });
    fireEvent.click(removeBtn);

    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/menu/items/10/photo' && c.options?.method === 'DELETE')).toBe(true));
    expect(within(dialog).queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument();
  });

  it('hides Find photo when the server answers 409 photos-not-set-up', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.endsWith('/categories')) return { ok: true, status: 200, json: async () => CATEGORIES };
      if (url.endsWith('/stations')) return { ok: true, status: 200, json: async () => [] };
      if (url === '/api/admin/menu/items') return { ok: true, status: 200, json: async () => [ITEM_PLAIN] };
      if (url.startsWith('/api/admin/menu/photo-search')) {
        return { ok: false, status: 409, json: async () => ({ code: 'photos-not-set-up' }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    }));

    renderMenu();
    const row = (await screen.findByText('Paneer Tikka', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));

    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Find photo' })).not.toBeInTheDocument());
  });

  it('picks a Pixabay photo, sends photoId, and shows credit link', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      calls.push({ url, options });
      if (url.endsWith('/categories')) return { ok: true, status: 200, json: async () => CATEGORIES };
      if (url.endsWith('/stations')) return { ok: true, status: 200, json: async () => [] };
      if (url === '/api/admin/menu/items') return { ok: true, status: 200, json: async () => [ITEM_PIXABAY] };
      if (url.startsWith('/api/admin/menu/photo-search?q=a')) return { ok: true, status: 400, json: async () => ({ message: 'short' }) };
      if (url.startsWith('/api/admin/menu/photo-search?q=Paneer')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 551, thumb: 'https://cdn.pixabay.com/p1.jpg', user: 'ChefOne', pageUrl: 'https://pixabay.com/photos/p1/' },
            { id: 552, thumb: 'https://cdn.pixabay.com/p2.jpg', user: 'ChefTwo', pageUrl: 'https://pixabay.com/photos/p2/' },
          ],
        };
      }
      if (url === '/api/admin/menu/items/10/photo/pixabay' && options.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            menuItemId: 10,
            photoVersion: 777777,
            credit: 'ChefTwo',
            creditUrl: 'https://pixabay.com/photos/p2/',
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    }));

    renderMenu();
    const row = (await screen.findByText('Paneer Tikka', {}, { timeout: 5000 })).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));

    const editDialog = screen.getByRole('dialog');
    expect(within(editDialog).getByRole('link', { name: 'Image by AshaChef on Pixabay' }))
      .toHaveAttribute('href', 'https://pixabay.com/photos/paneer-10/');

    const findBtn = await within(editDialog).findByRole('button', { name: 'Find photo' });
    fireEvent.click(findBtn);

    const picker = await screen.findByRole('dialog', { name: 'Find photo' });
    expect(within(picker).getByRole('link', { name: 'Images from Pixabay' })).toHaveAttribute('href', 'https://pixabay.com/');
    const secondThumb = await within(picker).findByRole('button', { name: /ChefTwo/i });
    fireEvent.click(secondThumb);
    fireEvent.click(within(picker).getByRole('button', { name: 'Use this photo' }));

    await waitFor(() => {
      const pick = calls.find((c) => c.url === '/api/admin/menu/items/10/photo/pixabay');
      expect(pick).toBeTruthy();
      expect(JSON.parse(pick.options.body)).toEqual({ photoId: 552 });
    });

    await waitFor(() => {
      expect(within(editDialog).getByRole('link', { name: 'Image by ChefTwo on Pixabay' }))
        .toHaveAttribute('href', 'https://pixabay.com/photos/p2/');
    });
  });

  it('shows a photo on POS tile only when photoVersion is present and showPosPhotos is on', async () => {
    const posItems = [
      { id: 1, name: 'Chai', price: 20, category: 'Drinks', categoryId: 1, isVeg: true, isAvailable: true, taxRate: 5, photoVersion: 111 },
      { id: 2, name: 'Samosa', price: 30, category: 'Snacks', categoryId: 2, isVeg: true, isAvailable: true, taxRate: 5, photoVersion: null },
    ];
    let showPosPhotos = true;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/menuitems') return { ok: true, status: 200, json: async () => posItems };
      if (url === '/api/tables') return { ok: true, status: 200, json: async () => [] };
      if (url === '/api/store/settings') return { ok: true, status: 200, json: async () => ({ defaultOrderType: 'Takeaway', dineInEnabled: false, takeawayEnabled: true, showPosPhotos }) };
      return { ok: true, status: 200, json: async () => ({}) };
    }));

    const { unmount } = render(<MemoryRouter><I18nProvider><ToastProvider><POSMenu /></ToastProvider></I18nProvider></MemoryRouter>);
    const chaiBtn = await screen.findByRole('button', { name: 'Add Chai' }, { timeout: 5000 });
    expect(chaiBtn.querySelector('img.pos-item-photo')).toHaveAttribute('src', '/api/menu/items/1/photo?v=111');
    const samosaBtn = screen.getByRole('button', { name: 'Add Samosa' });
    expect(samosaBtn.querySelector('img')).toBeNull();
    unmount();

    showPosPhotos = false;
    render(<MemoryRouter><I18nProvider><ToastProvider><POSMenu /></ToastProvider></I18nProvider></MemoryRouter>);
    const chaiOff = await screen.findByRole('button', { name: 'Add Chai' }, { timeout: 5000 });
    expect(chaiOff.querySelector('img')).toBeNull();
  });
});
