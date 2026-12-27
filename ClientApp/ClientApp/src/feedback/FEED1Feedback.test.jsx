// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PlatformFeedbackPage from './PlatformFeedbackPage';
import SendFeedbackPage from './SendFeedbackPage';

const LINE = { id: 7, kind: 'problem', text: 'Bill print is <b>too small</b>', page: '/retail/billing', business: 'Shree Kirana', tenantId: 0, licenceId: 3, businessType: 'grocery', userName: 'Asha',
  role: 'cashier', phone: '98250 12345', version: '3.2.8', edition: 'shop-pc', device: 'Chrome 130', language: 'gu', status: 'new', answer: null, answeredAt: null, createdAt: '2026-12-25T05:00:00Z' };
let calls;
let answers;
const answer = (status, body) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body });

beforeEach(() => {
  calls = [];
  answers = { own: [], post: answer(200, { id: 1, sent: true }), put: answer(200, LINE), table: { new: 1, work: 0, done: 4, lines: [LINE] } };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    calls.push([init?.method ?? 'GET', url, init?.body ? JSON.parse(init.body) : null]);
    if (init?.method === 'POST') return answers.post;
    if (init?.method === 'PUT') return answers.put;
    return answer(200, url.startsWith('/api/platform') ? answers.table : answers.own);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const show = (element, lang = 'en') => render(<I18nProvider initialLang={lang}><ToastProvider>{element}</ToastProvider></I18nProvider>);
const posts = () => calls.filter((c) => c[0] === 'POST').map((c) => c[2]);

describe('FEED1 Send feedback', () => {
  it('sends the kind and the words, and a second try keeps the same number', async () => {
    answers.post = answer(500, {});
    show(<SendFeedbackPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Idea' }));
    fireEvent.change(screen.getByLabelText('What would help you?'), { target: { value: '  Show the profit of a day  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    // It failed: the words stay, and the next press is the same feedback.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
    expect(screen.getByLabelText('What would help you?')).toHaveValue('  Show the profit of a day  ');
    answers.post = answer(200, { id: 1, sent: true });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Thank you. We have it and will answer here.')).toBeInTheDocument();
    const [first, second] = posts();
    expect(first).toMatchObject({ kind: 'idea', text: 'Show the profit of a day', language: 'en' });
    expect(first.clientId).toMatch(/^[0-9a-f]{32}$/);
    expect(second.clientId).toBe(first.clientId);
    expect(screen.getByLabelText('What would help you?')).toHaveValue('');
  });

  it('does not send a word of three letters, and says when a shop PC keeps it (neg)', async () => {
    answers.post = answer(200, { id: 1, sent: false });
    show(<SendFeedbackPage />);
    fireEvent.change(await screen.findByLabelText('What went wrong?'), { target: { value: ' bad ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Write a few words more, so that we understand it.')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('What went wrong?'), { target: { value: 'The drawer does not open' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('No internet now. It is kept and goes out by itself.')).toBeInTheDocument();
  });

  it('shows what was sent before, with the state and the answer', async () => {
    answers.own = [
      { id: 2, kind: 'idea', text: 'Show the profit', userName: 'Asha', createdAt: '2026-12-25T05:00:00Z', sent: true, status: 'done', answer: 'It is in 3.7.0', answeredAt: '2026-12-25T07:00:00Z' },
      { id: 1, kind: 'problem', text: 'The drawer', userName: '', createdAt: '2026-12-24T05:00:00Z', sent: false, status: 'new', answer: null },
    ];
    show(<SendFeedbackPage />);
    const [done, waiting] = await screen.findAllByRole('listitem');
    expect(done).toHaveTextContent('Done');
    expect(done).toHaveTextContent('It is in 3.7.0');
    expect(waiting).toHaveTextContent('Waits for internet');
    expect(waiting).not.toHaveTextContent('Answer');
  });
});

describe('FEED1 Feedback table of the platform owner', () => {
  it('shows who, where and which version, and writes the answer', async () => {
    show(<PlatformFeedbackPage />);
    const row = (await screen.findByText('Bill print is <b>too small</b>')).closest('tr');
    for (const text of ['Shree Kirana', 'cashier', '98250 12345', '/retail/billing · 3.2.8 · shop PC']) expect(row.textContent.toLowerCase()).toContain(text.toLowerCase());
    expect(screen.getByRole('button', { name: 'All (5)' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(within(row).getByRole('button', { name: 'Open' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Chrome 130')).toBeInTheDocument();
    expect(dialog.getByText('Gujarati')).toBeInTheDocument();
    expect(dialog.getByRole('link', { name: 'Write on WhatsApp' }).href).toContain('9825012345');
    fireEvent.change(dialog.getByLabelText('State'), { target: { value: 'done' } });
    fireEvent.change(dialog.getByLabelText('Answer (the business reads it)'), { target: { value: 'Bigger letters come in 3.2.9' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c[0] === 'PUT')).toEqual(['PUT', '/api/platform/feedback/7', { status: 'done', answer: 'Bigger letters come in 3.2.9' }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('filters by state, kind and words, and stays open with the words when saving fails (neg)', async () => {
    show(<PlatformFeedbackPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'New (1)' }));
    fireEvent.change(screen.getByLabelText('What is it?'), { target: { value: 'idea' } });
    fireEvent.change(screen.getByLabelText('Search text, business, name or mobile'), { target: { value: 'kirana & co' } });
    await waitFor(() => expect(calls.at(-1)[1]).toBe('/api/platform/feedback?status=new&kind=idea&q=kirana+%26+co'));
    answers.put = answer(400, { message: 'Keep it under 1,000 letters.' });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Keep it under 1,000 letters.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('says when there is nothing yet and when nothing fits the filter', async () => {
    answers.table = { new: 0, work: 0, done: 0, lines: [] };
    show(<PlatformFeedbackPage />);
    expect(await screen.findByText('No feedback yet.')).toBeInTheDocument();
    answers.table = { new: 3, work: 0, done: 0, lines: [] };
    fireEvent.click(screen.getByRole('button', { name: 'Done (0)' }));
    expect(await screen.findByText('Nothing found with this filter.')).toBeInTheDocument();
  });
});
