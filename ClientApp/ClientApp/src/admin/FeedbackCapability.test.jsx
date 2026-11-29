// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import FeedbackListPage from './FeedbackListPage';
import FeedbackSettingCard from './FeedbackSettingCard';

const FEEDBACK_OFF = 'Feedback is not in your plan. Ask your provider to switch it on.';
const OFF_BODY = { ok: false, status: 403, json: async () => ({ message: FEEDBACK_OFF, capability: 'feedback' }) };

const wrap = (ui) => render(<MemoryRouter><I18nProvider><ToastProvider>{ui}</ToastProvider></I18nProvider></MemoryRouter>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// C7e: a business without feedback sees the server's plan message on Guest feedback and on the feedback switch.
describe('Guest feedback page when the business has no feedback', () => {
  it('shows the server message without Download (CSV) or Try again', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => OFF_BODY));
    wrap(<FeedbackListPage />);
    expect(await screen.findByText(FEEDBACK_OFF)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Guest feedback' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Download (CSV)' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('a 403 without a message shows the general error without Try again', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 403, json: async () => { throw new Error('empty body'); } })));
    wrap(<FeedbackListPage />);
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('other errors stay as before: Try again and Download (CSV)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
    wrap(<FeedbackListPage />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download (CSV)' })).toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_OFF)).not.toBeInTheDocument();
  });

  it('with feedback and no ratings yet shows the empty hint and no plan message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ count: 0, average: null, items: [] }) })));
    wrap(<FeedbackListPage />);
    expect(await screen.findByText('No feedback yet. Turn on the feedback QR on the Store page.')).toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_OFF)).not.toBeInTheDocument();
  });
});

describe('Feedback switch when the business has no feedback', () => {
  it('a refused switch shows the server message and stays off', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => OFF_BODY));
    wrap(<FeedbackSettingCard />);
    const toggle = screen.getByRole('switch', { name: 'Print a feedback QR on every bill' });
    fireEvent.click(toggle);
    expect(await screen.findByText(FEEDBACK_OFF)).toBeInTheDocument();
    expect(toggle).not.toBeChecked();
  });

  it('other errors still show the general error', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => (options.method === 'PUT'
      ? { ok: false, status: 500, json: async () => ({}) }
      : { ok: true, status: 200, json: async () => ({ enabled: false }) })));
    wrap(<FeedbackSettingCard />);
    fireEvent.click(screen.getByRole('switch', { name: 'Print a feedback QR on every bill' }));
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_OFF)).not.toBeInTheDocument();
  });
});
