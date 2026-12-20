// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import RetailLabelsPage from './RetailLabelsPage';

// RTL10 (Mahesh, 15 Dec 2026): shelf price labels screen.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ATTA = { id: 1, name: 'Aashirvaad Atta 5kg', localName: 'આશીર્વાદ આટો', mrp: 310, sellingPrice: 289, unit: 'pack', barcodes: ['8901030865275'], shortCode: null };
const SUGAR = { id: 2, name: 'Sugar loose', localName: null, mrp: 48, sellingPrice: 48, unit: 'kg', barcodes: [], shortCode: 'SUG' };

function mockApi() {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const q = decodeURIComponent(url.split('q=')[1] ?? '').toLowerCase();
    return { ok: true, status: 200, json: async () => [ATTA, SUGAR].filter((p) => p.name.toLowerCase().includes(q)) };
  }));
}

const show = () => render(<I18nProvider initialLang="en"><RetailLabelsPage /></I18nProvider>);

async function find(text) {
  fireEvent.change(screen.getByLabelText('Product name or code'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));
}

describe('Shelf labels page', () => {
  it('adds products, shows the labels with price, MRP saving and barcode, and prints', async () => {
    mockApi();
    show();
    expect(screen.getByText('Add products to print their labels.')).toBeInTheDocument();
    await find('atta');
    const add = await screen.findByRole('button', { name: 'Add Aashirvaad Atta 5kg to the labels' });
    fireEvent.click(add);
    fireEvent.click(add);
    expect(screen.getByLabelText('Labels for Aashirvaad Atta 5kg')).toHaveValue('2');
    const labels = screen.getAllByTestId('retail-label');
    expect(labels).toHaveLength(2);
    expect(labels[0]).toHaveTextContent('₹289.00');
    expect(labels[0]).toHaveTextContent('MRP ₹310.00');
    expect(labels[0]).toHaveTextContent('Save ₹21.00');
    expect(within(labels[0]).getByRole('img', { name: 'Barcode 8901030865275' })).toBeInTheDocument();

    let printedWith = null;
    vi.spyOn(window, 'print').mockImplementation(() => { printedWith = document.body.classList.contains('retail-label-printing'); });
    fireEvent.click(screen.getByRole('button', { name: 'Print labels' }));
    expect(printedWith).toBe(true);
    expect(document.body.classList.contains('retail-label-printing')).toBe(false);
  });

  it('shows per kg and the short code for loose goods, and refuses wrong label counts', async () => {
    mockApi();
    show();
    await find('sugar');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Sugar loose to the labels' }));
    const label = screen.getByTestId('retail-label');
    expect(label).toHaveTextContent('per kg');
    expect(label).toHaveTextContent('SUG');
    expect(label).not.toHaveTextContent('Save');

    // 0 or more than 50 labels are refused, and nothing can print (negative).
    fireEvent.change(screen.getByLabelText('Labels for Sugar loose'), { target: { value: '0' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Type how many labels Sugar loose needs, from 1 to 50.');
    expect(screen.getByRole('button', { name: 'Print labels' })).toBeDisabled();
    expect(screen.queryByTestId('retail-label')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Sugar loose' }));
    expect(screen.getByText('Add products to print their labels.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says when no product matches and changes the label size', async () => {
    mockApi();
    show();
    await find('ghee');
    expect(await screen.findByText('No product found.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Label size'), { target: { value: 'strip' } });
    expect(screen.getByLabelText('Label size')).toHaveValue('strip');
  });
});
