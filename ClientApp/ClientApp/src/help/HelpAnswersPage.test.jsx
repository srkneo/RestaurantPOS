// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { clearAbout } from '../about/about';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import HelpAnswersPage, { shortName } from './HelpAnswersPage';
import OwnQuestionsCard from './OwnQuestionsCard';

const ASKED = { text: 'બિલ બે વાર કેમ?', count: 4, shops: 2, languages: ['gu'], pages: ['/orders'], versions: ['v3.2.3'], answerId: null, lastAt: '2026-12-24T10:00:00Z' };
const ADDED = { id: 'dark-mode', on: true, changedBy: 'me@pos.local', changedAt: '2026-12-24T09:00:00Z', answer: { q: { en: 'Is there a dark mode?', gu: null, hi: null }, words: 'night', steps: { en: ['No.', 'Make the screen darker.'], gu: null, hi: null }, types: ['cafe'] } };
let sent;
let refuse;

beforeEach(() => {
  clearAbout();
  sent = [];
  refuse = null;
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (init?.method) {
      sent.push([init.method, url, JSON.parse(init.body)]);
      return refuse ? { ok: false, status: 400, json: async () => ({ errors: refuse }) } : { ok: true, status: 200, json: async () => ({}) };
    }
    const body = {
      '/api/platform/help/questions': [ASKED, { ...ASKED, text: 'Dark mode please', count: 1, languages: ['en'], answerId: 'dark-mode' }],
      '/api/platform/help/answers': [ADDED],
      '/api/platform/help/log?take=50': [{ id: 1, createdAt: '2026-12-24T09:00:00Z', by: 'me@pos.local', action: 'Created', entityId: 'dark-mode' }],
      '/api/platform/outlet-types': { types: [{ key: 'cafe', name: 'Cafe' }, { key: 'grocery', name: 'Grocery' }] },
      '/api/help/questions': [{ ...ASKED, text: 'Why is it red?' }],
      '/api/about': { version: '3.2.3', whatsApp: '9876543210' },
    }[url];
    return body ? { ok: true, json: async () => body } : { ok: false, json: async () => ({}) };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const show = (element) => render(<I18nProvider initialLang="en"><ToastProvider>{element}</ToastProvider></I18nProvider>);
const rowOf = async (text) => (await screen.findByText(text)).closest('tr');

describe('HELP1c questions without an answer (platform)', () => {
  it('lists the questions, most asked first, and answers one in the language it was asked', async () => {
    show(<HelpAnswersPage />);
    const row = await rowOf(ASKED.text);
    expect(within(row).getByText('4')).toBeInTheDocument();
    expect(within(row).getByText('gu · /orders · v3.2.3')).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: 'Answer it' }));
    const gujarati = within(screen.getByRole('group', { name: 'Gujarati' }));
    expect(gujarati.getByLabelText('Question')).toHaveValue(ASKED.text);
    const english = within(screen.getByRole('group', { name: 'English' }));
    fireEvent.change(english.getByLabelText('Question'), { target: { value: 'Why is my bill there twice?' } });
    expect(screen.getByLabelText('Short name')).toHaveValue('why-is-my-bill-there-twice');
    expect(screen.getByText('Write the English question and at least 2 steps.')).toBeInTheDocument();
    fireEvent.change(english.getByLabelText('Steps, one on each line'), { target: { value: 'Orders -> Print\n\n You see: one bill. ' } });
    const preview = within(screen.getByRole('region', { name: 'Preview' }));
    expect(preview.getByText('Orders').tagName).toBe('STRONG');
    expect(preview.getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cafe' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and show it' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual(['PUT', '/api/platform/help/answers/why-is-my-bill-there-twice', {
      answer: { q: { en: 'Why is my bill there twice?', gu: ASKED.text, hi: '' }, words: '', types: ['cafe'], steps: { en: ['Orders → Print', 'You see: one bill.'], gu: [], hi: [] } },
      on: true, question: ASKED.text,
    }]);
    expect(await rowOf(ASKED.text)).toBeInTheDocument(); // back on the list
  });

  it('opens the added answer that did not help, and shows what the server refuses at its field', async () => {
    show(<HelpAnswersPage />);
    fireEvent.click(within(await rowOf(/Dark mode please/)).getByRole('button', { name: 'Answer it' }));
    expect(screen.getByLabelText('Short name')).toHaveValue('dark-mode');
    expect(screen.getByLabelText('Short name')).toBeDisabled();
    expect(within(screen.getByRole('group', { name: 'English' })).getByLabelText('Steps, one on each line')).toHaveValue('No.\nMake the screen darker.');
    refuse = { 'steps.en': ['Plain text only, without < > { }. An arrow is ->'] };
    fireEvent.click(screen.getByRole('button', { name: 'Save and show it' }));
    expect(await screen.findByText('Plain text only, without < > { }. An arrow is ->')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await rowOf(ASKED.text)).toBeInTheDocument();
  });

  it('switches an answer off and takes a question off the list', async () => {
    show(<HelpAnswersPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(sent[0]).toEqual(['PUT', '/api/platform/help/answers/dark-mode', { answer: ADDED.answer, on: false }]));
    fireEvent.click(within(await rowOf(ASKED.text)).getByRole('button', { name: 'Take off the list' }));
    await waitFor(() => expect(sent[1]).toEqual(['POST', '/api/platform/help/questions/remove', { text: ASKED.text }]));
  });

  it('says when it can not load, and tries again', async () => {
    const good = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
    show(<HelpAnswersPage />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    vi.stubGlobal('fetch', good);
    fireEvent.click(retry);
    expect(await rowOf(ASKED.text)).toBeInTheDocument();
  });

  it('makes a short name of a question', () => {
    expect(shortName('How do I print a bill (twice)?')).toBe('how-do-i-print-a-bill-twice');
    expect(shortName('બિલ')).toBe('');
    expect(shortName('a '.repeat(60)).length).toBeLessThanOrEqual(50);
  });
});

describe('HELP1c questions of a shop PC', () => {
  it('lets the owner send them on WhatsApp', async () => {
    show(<OwnQuestionsCard />);
    const link = await screen.findByRole('link', { name: 'Send them on WhatsApp' });
    expect(screen.getByText('Why is it red?')).toBeInTheDocument();
    expect(decodeURIComponent(link.getAttribute('href'))).toBe('https://wa.me/919876543210?text=Questions about the POS without an answer (v3.2.3):\n- Why is it red?');
  });

  it('shows nothing when there is none', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [] })));
    const { container } = show(<OwnQuestionsCard />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/help/questions'));
    expect(container.querySelector('section')).toBeNull();
  });
});
