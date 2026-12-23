// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailStarterPanel from './RetailStarterPanel';

// P6-06b (Mahesh, 15 Dec 2026): starter products and the price sheet on Grocery products.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const GROUPS = [
  { key: 'staples', name: 'Atta, rice, sugar and salt', items: 27, added: 0 },
  { key: 'dal', name: 'Dal and pulses', items: 16, added: 0 },
  { key: 'oil', name: 'Oil and ghee', items: 15, added: 0 },
];

function mockApi({ list = [200, GROUPS], imported, sheet } = {}) {
  const calls = [];
  let groups = list;
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    const body = options?.body ? JSON.parse(options.body) : null;
    calls.push({ method, url, body });
    let answer;
    if (method === 'GET') answer = groups;
    else if (url === '/api/retail/starter/import') {
      answer = imported ?? [200, { added: 16, skipped: 0 }];
      if (answer[0] < 300) groups = [200, GROUPS.map((g) => (body.groups.includes(g.key) ? { ...g, added: g.items } : g))];
    } else answer = sheet ?? [200, { updated: 2, onSale: 2 }];
    return { ok: answer[0] < 300, status: answer[0], json: async () => answer[1] };
  }));
  return calls;
}

const show = (lang = 'en', onChanged = () => {}) =>
  render(<I18nProvider initialLang={lang}><ToastProvider><RetailStarterPanel onChanged={onChanged} /></ToastProvider></I18nProvider>);

const csvFile = (text) => {
  const file = new File(['x'], 'grocery-prices-to-check.csv', { type: 'text/csv' });
  Object.defineProperty(file, 'text', { value: async () => text });
  return file;
};

describe('Starter products', () => {
  it('adds the picked groups switched off and refreshes the counts', async () => {
    const onChanged = vi.fn();
    const calls = mockApi();
    show('en', onChanged);
    fireEvent.click(await screen.findByLabelText(/Dal and pulses/, {}, { timeout: 5000 }));
    fireEvent.click(screen.getByLabelText(/Oil and ghee/));
    fireEvent.click(screen.getByLabelText(/Oil and ghee/));
    expect(screen.getAllByText('16 products, 0 in your store')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Add products' }));

    expect(await screen.findByText('Added 16 products (0 already in your store). They are not on sale until you check the prices.')).toBeInTheDocument();
    const sent = calls.find((c) => c.method === 'POST');
    expect(sent.url).toBe('/api/retail/starter/import');
    expect(sent.body).toEqual({ groups: ['dal'] });
    expect(await screen.findByText('16 products, 16 in your store')).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Download products not on sale' })).toHaveAttribute('href', '/api/retail/products/price-sheet.csv?waiting=true');
  });

  it('shows the groups in Gujarati', async () => {
    mockApi();
    show('gu');
    expect(await screen.findByLabelText(/દાળ અને કઠોળ/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('શરૂઆતની વસ્તુઓ')).toBeInTheDocument();
  });

  it('asks for a group before sending anything (negative)', async () => {
    const calls = mockApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add products' }, { timeout: 5000 }));
    expect(screen.getByRole('alert')).toHaveTextContent('Pick at least one group of products.');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(screen.queryByRole('link', { name: 'Download products not on sale' })).not.toBeInTheDocument();
  });

  it("shows the server's reason when adding is refused (negative)", async () => {
    mockApi({ imported: [400, { message: 'There is no group of starter products called toys.' }] });
    show();
    fireEvent.click(await screen.findByLabelText(/Dal and pulses/, {}, { timeout: 5000 }));
    fireEvent.click(screen.getByRole('button', { name: 'Add products' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('There is no group of starter products called toys.');
  });

  it('stays hidden for staff who cannot use it (negative)', async () => {
    const calls = mockApi({ list: [403, { message: 'No.' }] });
    show();
    await vi.waitFor(() => expect(calls.length).toBe(1));
    expect(screen.queryByTestId('retail-starter')).not.toBeInTheDocument();
  });

  it('uploads a filled price sheet', async () => {
    const onChanged = vi.fn();
    const calls = mockApi();
    show('en', onChanged);
    const input = await screen.findByLabelText('Upload filled sheet', {}, { timeout: 5000 });
    const text = 'Id,Name,Local name,Category,Unit,GST %,MRP,Selling price,Cost price,On sale\n7,Toor dal loose,,Dal and pulses,kg,5,160,150,,yes\n';
    fireEvent.change(input, { target: { files: [csvFile(text)] } });

    expect(await screen.findByText('Prices saved for 2 products. 2 rows of the sheet are on sale.')).toBeInTheDocument();
    const sent = calls.find((c) => c.method === 'POST');
    expect(sent.url).toBe('/api/retail/products/price-sheet');
    expect(sent.body).toEqual({ csv: text });
    expect(onChanged).toHaveBeenCalled();
  });

  it('lists the bad rows when the sheet is refused (negative)', async () => {
    mockApi({ sheet: [400, { message: 'Nothing was changed. Fix these rows and upload the sheet again.', rows: ['Row 2: The selling price cannot be more than the MRP.', 'Row 3: No product of this store has Id 99999.'], more: 4 }] });
    show();
    const input = await screen.findByLabelText('Upload filled sheet', {}, { timeout: 5000 });
    fireEvent.change(input, { target: { files: [csvFile('Id,MRP\n')] } });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Nothing was changed. Fix these rows and upload the sheet again.');
    expect(alert).toHaveTextContent('Row 2: The selling price cannot be more than the MRP.');
    expect(alert).toHaveTextContent('Row 3: No product of this store has Id 99999.');
    expect(alert).toHaveTextContent('and 4 more rows with mistakes.');
  });
});
