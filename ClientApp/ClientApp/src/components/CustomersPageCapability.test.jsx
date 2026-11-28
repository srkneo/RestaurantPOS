// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import CustomersPage from './CustomersPage';
import LoyaltyPanel from './LoyaltyPanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const OFF = 'Loyalty is not in your plan. Ask your provider to switch it on.';

const stub = (handler) => {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    calls.push(url);
    const [status, body] = handler(url);
    return { ok: status < 300, status, json: async () => body };
  }));
  return calls;
};

const showPage = () => render(<I18nProvider><ToastProvider><CustomersPage /></ToastProvider></I18nProvider>);

// C7b: the server answers 403 with a message when the business does not have loyalty.
describe('Loyalty guests page when the feature is switched off', () => {
  it('shows the server message, no Add guest button, no search box and no Try again', async () => {
    stub(() => [403, { message: OFF, capability: 'loyalty' }]);
    showPage();
    expect(await screen.findByText(OFF)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add guest' })).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('a 403 without a message shows the general error and no Add guest button', async () => {
    stub(() => [403, null]);
    showPage();
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add guest' })).not.toBeInTheDocument();
  });

  it('other server errors still offer Try again and the Add guest button', async () => {
    stub(() => [500, {}]);
    showPage();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add guest' })).toBeInTheDocument();
    expect(screen.queryByText(OFF)).not.toBeInTheDocument();
  });

  it('feature on: an empty list shows as before', async () => {
    stub(() => [200, []]);
    showPage();
    expect(await screen.findByText('No loyalty guests yet. Add a guest who agrees to collect points.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add guest' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
  });
});

describe('Loyalty panel on the bill', () => {
  const panel = () => render(
    <I18nProvider><ToastProvider>
      <div data-testid="bill"><LoyaltyPanel phone="9825012345" name="Asha" due={500} canUse busy={false} refreshKey={0} onUse={() => {}} /></div>
    </ToastProvider></I18nProvider>);

  it('feature on: a new mobile number offers Add to loyalty', async () => {
    stub((url) => (url === '/api/customers/settings' ? [200, { enabled: true, rupeesPerPoint: 100, pointValue: 1 }] : [404, null]));
    panel();
    expect(await screen.findByRole('button', { name: 'Add to loyalty' })).toBeInTheDocument();
  });

  it('feature off: shows nothing and never looks up the guest', async () => {
    const calls = stub(() => [403, { message: OFF, capability: 'loyalty' }]);
    panel();
    await vi.waitFor(() => expect(calls).toContain('/api/customers/settings'));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('bill')).toBeEmptyDOMElement();
    expect(calls.some((u) => u.startsWith('/api/customers/by-phone'))).toBe(false);
  });
});
