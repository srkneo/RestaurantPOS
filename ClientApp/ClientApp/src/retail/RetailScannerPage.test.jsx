// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import RetailScannerPage from './RetailScannerPage';

const answers = {};
beforeEach(() => {
  for (const key of Object.keys(answers)) delete answers[key];
  answers['8901000000019'] = [200, { name: 'Salt 1 kg' }];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const [status, body] = answers[decodeURIComponent(url.split('/').pop())] ?? [404, {}];
    return { ok: status < 400, status, json: async () => body };
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open() {
  render(<MemoryRouter><I18nProvider initialLang="en"><RetailScannerPage /></I18nProvider></MemoryRouter>);
  return screen.getByLabelText('Click here, then scan any pack');
}
// The keys carry a scanner's own times (5 ms apart), so a busy PC changes nothing.
let clock = 1000;
function press(box, key) {
  clock += 5;
  const event = createEvent.keyDown(box, { key });
  Object.defineProperty(event, 'timeStamp', { value: clock });
  return fireEvent(box, event);
}
function scan(box, code, end = 'Enter') {
  for (const key of code) {
    press(box, key);
    fireEvent.change(box, { target: { value: box.value + key } });
  }
  return end === null ? true : press(box, end);
}
const result = () => screen.getByTestId('scanner-result');

describe('SCAN1 barcode scanner page', () => {
  it('starts in the test box; a good scan names the product, empties the box and is counted', async () => {
    const box = open();
    expect(box).toHaveFocus();
    expect(result()).toBeEmptyDOMElement();
    scan(box, '8901000000019');
    expect(result()).toHaveTextContent('Your scanner works');
    expect(result()).toHaveTextContent('It read: 8901000000019');
    expect(await screen.findByText('Your product: Salt 1 kg')).toBeInTheDocument();
    expect(box).toHaveValue('');
    expect(screen.getByRole('link', { name: 'Open the counter' })).toHaveAttribute('href', '/retail/billing');

    scan(box, '8901000000026');
    expect(await screen.findByText('This code is not in your products yet.')).toBeInTheDocument();
    expect(screen.queryByText('Your product: Salt 1 kg')).toBeNull();
    expect(result()).toHaveTextContent('Good scans: 2');
  });

  it('negative: a scanner without Enter is told so after a moment, and asks nothing', async () => {
    const box = open();
    scan(box, '8901000000019', null);
    expect(result()).toBeEmptyDOMElement();
    await waitFor(() => expect(result()).toHaveTextContent('The scanner does not press Enter'), { timeout: 3000 });
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Open the counter' })).toBeNull();
  });

  it('negative: Tab after a code stays on the page and is explained; Tab alone leaves the box as always', () => {
    const box = open();
    expect(scan(box, '8901000000019', 'Tab')).toBe(false);
    expect(result()).toHaveTextContent('The scanner presses Tab, not Enter');
    expect(fireEvent.keyDown(box, { key: 'Tab' })).toBe(true);
  });

  it('negative: a wrong last digit and another keyboard language', () => {
    const box = open();
    scan(box, '8901000000018');
    expect(result()).toHaveTextContent('The number is not complete or not right');
    scan(box, '૮૯૦૧૦૦૦૦૦૦૦૧૯');
    expect(result()).toHaveTextContent('The keyboard of this device is in another language');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says how to connect a scanner and what to try when nothing happens', () => {
    open();
    for (const text of ['With a cable:', 'Wireless with a small USB receiver:', 'Bluetooth:']) expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByText(/Open Notepad and scan/)).toBeInTheDocument();
  });

  it('a lost connection keeps the good result and names no product', async () => {
    fetch.mockRejectedValue(new Error('offline'));
    const box = open();
    scan(box, '8901000000019');
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(result()).toHaveTextContent('Your scanner works');
    expect(result()).not.toHaveTextContent('Your product');
  });
});
