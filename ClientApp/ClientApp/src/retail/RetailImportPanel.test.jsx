// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailImportPanel from './RetailImportPanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CHECK = {
  saved: false, new: 312, skipped: 4, withStock: 300, columns: ['Name (Item name)', 'MRP (MRP)'], ignored: ['Rack no'],
  sample: ['Parle-G 100 g: MRP ₹10, price ₹10, GST 5%'],
};
const answer = (body, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => body });
const open = (fetcher, onChanged) => {
  vi.stubGlobal('fetch', fetcher);
  render(<I18nProvider initialLang="en"><ToastProvider><RetailImportPanel onChanged={onChanged} /></ToastProvider></I18nProvider>);
};
const pick = (name = 'stock.xlsx') => {
  const file = new File(['x'], name);
  fireEvent.change(screen.getByLabelText('Choose Excel or CSV file'), { target: { files: [file] } });
  return file;
};

describe('Import products from Excel or CSV', () => {
  it('checks the file first, shows what it found and adds only after the button', async () => {
    const onChanged = vi.fn();
    const fetcher = vi.fn(async (url) => answer(url.endsWith('save=true') ? { ...CHECK, saved: true } : CHECK));
    open(fetcher, onChanged);
    const file = pick();
    expect(await screen.findByText('stock.xlsx: 312 new products')).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe('/api/retail/products/import?save=false');
    expect(fetcher.mock.calls[0][1].body.get('file').name).toBe(file.name);
    const box = screen.getByTestId('retail-import-check');
    expect(box).toHaveTextContent('4 are already in your shop and stay as they are');
    expect(box).toHaveTextContent('Name (Item name), MRP (MRP)');
    expect(box).toHaveTextContent('Not used: Rack no');
    expect(box).toHaveTextContent('Parle-G 100 g: MRP ₹10');
    expect(onChanged).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Add 312 products' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(fetcher.mock.calls[1][0]).toBe('/api/retail/products/import?save=true');
    expect(screen.getByText('312 products added.')).toBeInTheDocument();
    expect(screen.queryByTestId('retail-import-check')).not.toBeInTheDocument();
  });

  it('lists the wrong rows and offers no Add button', async () => {
    open(vi.fn(async () => answer({ message: 'Nothing was added. Fix these rows and choose the file again.', rows: ['Row 5: Enter the product name.'], more: 7 }, false)));
    pick('list.csv');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Nothing was added');
    expect(alert).toHaveTextContent('Row 5: Enter the product name.');
    expect(alert).toHaveTextContent('7');
    expect(screen.queryByRole('button', { name: /^Add/ })).not.toBeInTheDocument();
  });

  it('has nothing to add when every product is already there, and Cancel puts the file away', async () => {
    open(vi.fn(async () => answer({ ...CHECK, new: 0, skipped: 20, withStock: 0, sample: [], ignored: [] })));
    pick();
    expect(await screen.findByText('stock.xlsx: 0 new products')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('retail-import-check')).not.toBeInTheDocument();
  });

  it('says so when the internet is gone, and links the sample file', async () => {
    open(vi.fn(async () => { throw new Error('offline'); }));
    expect(screen.getByRole('link', { name: 'Download a sample file' })).toHaveAttribute('href', '/api/retail/products/import/sample.csv');
    pick();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
