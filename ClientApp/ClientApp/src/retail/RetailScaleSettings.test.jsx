// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailScaleSettings from './RetailScaleSettings';

// P6-04b (Mahesh, 15 Dec 2026): the owner's weighing scale label settings on Grocery products.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mockApi({ get = [200, { shiftsRequired: false, voidPinRequired: false, scaleLabels: false, scalePrefix: '21', scaleValue: 'weight' }], put } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const method = options?.method ?? 'GET';
    const body = options?.body ? JSON.parse(options.body) : null;
    calls.push({ method, url, body });
    const answer = method === 'PUT'
      ? (put ?? [200, { shiftsRequired: false, voidPinRequired: false, ...body }])
      : get;
    return { ok: answer[0] < 300, status: answer[0], json: async () => answer[1] };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailScaleSettings /></ToastProvider></I18nProvider>);

describe('Weighing scale label settings', () => {
  it('shows the settings with an example and saves them', async () => {
    const calls = mockApi();
    show();
    const box = await screen.findByLabelText('Read barcodes printed by the weighing scale', {}, { timeout: 5000 });
    expect(box).not.toBeChecked();
    expect(screen.getByTestId('retail-scale-example')).toHaveTextContent('Example: 2100101007507 is PLU 101 with 750 g.');

    fireEvent.click(box);
    fireEvent.change(screen.getByLabelText('Labels start with'), { target: { value: '24' } });
    fireEvent.change(screen.getByLabelText('After the PLU the label has'), { target: { value: 'price' } });
    expect(screen.getByTestId('retail-scale-example')).toHaveTextContent('with ₹31.00.');
    expect(screen.getByText("With price labels the bill uses today's price per kg, so it can differ from the label by a paisa or two.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save scale settings' }));

    expect(await screen.findByText('Scale label settings saved.')).toBeInTheDocument();
    const sent = calls.find((c) => c.method === 'PUT');
    expect(sent.url).toBe('/api/retail/settings');
    expect(sent.body).toEqual({ scaleLabels: true, scalePrefix: '24', scaleValue: 'price' });
  });

  it("shows the server's reason when saving is refused (negative)", async () => {
    mockApi({ put: [400, { message: 'Scale labels must start with two digits from 20 to 29.' }] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Save scale settings' }, { timeout: 5000 }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Scale labels must start with two digits from 20 to 29.');
  });

  it('stays hidden when the settings cannot be read (negative)', async () => {
    const calls = mockApi({ get: [403, { message: 'Grocery billing is not on for this outlet.' }] });
    show();
    await waitFor(() => expect(calls.length).toBe(1));
    expect(screen.queryByTestId('retail-scale-settings')).not.toBeInTheDocument();
  });
});
