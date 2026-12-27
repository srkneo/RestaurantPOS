// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { clearAbout } from '../about/about';
import { CapabilityProvider } from '../CapabilityContext';
import { I18nProvider } from '../i18n/I18nContext';
import HelpBox, { openHelp } from './HelpBox';

const signedIn = { user: { roles: ['admin'] } };
vi.mock('../AuthContext', () => ({ useAuth: () => signedIn }));
let ai;
const asks = () => fetch.mock.calls.filter(([url, init]) => url === '/api/help/ai' && init?.method === 'POST').map(([, init]) => JSON.parse(init.body));
const type = async (text) => { const input = await screen.findByRole('combobox', { name: 'Ask a question about the software' }); fireEvent.change(input, { target: { value: text } }); return input; };
const open = async (question) => {
  render(<I18nProvider initialLang="en"><MemoryRouter initialEntries={['/orders']}><CapabilityProvider><HelpBox /></CapabilityProvider></MemoryRouter></I18nProvider>);
  act(() => openHelp());
  await screen.findAllByRole('option');
  const input = await type(question);
  await screen.findByRole('button', { name: 'Find the answer' });
  return input;
};

beforeEach(() => {
  localStorage.clear();
  clearAbout();
  ai = async () => ({ state: 'none' });
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (url === '/api/help/ai') return { ok: true, json: async () => (init?.method === 'POST' ? ai(init) : { on: true, titles: 20 }) };
    const body = {
      '/api/me/capabilities': { capabilities: ['tables', 'kitchen-screen', 'stock', 'loyalty', 'tokens'] },
      '/api/licence/status': { required: false },
      '/api/about': { version: '3.2.4', phone: '+91 98765 43210', whatsApp: '9876543210' },
    }[url];
    return body ? { ok: true, json: async () => body } : { ok: false, json: async () => ({}) };
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('HELP2 the AI helper in the box', () => {
  it('opens the answer that was chosen, with our own steps, and says who chose it', async () => {
    ai = async () => ({ state: 'found', id: 'kot-not-printing' });
    const input = await open('chef gets no paper from the machine');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('heading', { level: 3, name: 'The KOT does not print in the kitchen. Why?' })).toBeInTheDocument();
    expect(screen.getByText(/The AI helper chose this answer/)).toBeInTheDocument();
    expect(asks()).toHaveLength(1);
    expect(asks()[0].choices.length).toBeLessThanOrEqual(24);
  });

  it('asks back when it can be both, and the tap opens the answer', async () => {
    ai = async () => ({ state: 'found', id: 'ask-print' });
    await open('kitchen printer bill nathi chaltu');
    fireEvent.click(screen.getByRole('button', { name: 'Find the answer' }));
    const back = await screen.findByRole('group', { name: 'What does not print?' });
    expect(within(back).getAllByRole('button').map((b) => b.textContent)).toEqual(['The bill', 'The kitchen ticket']);
    expect(within(back).getAllByRole('button')[0]).toHaveFocus();
    fireEvent.click(within(back).getByRole('button', { name: 'The kitchen ticket' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'The KOT does not print in the kitchen. Why?' })).toBeInTheDocument();
    expect(screen.queryByText(/The AI helper chose this answer/)).not.toBeInTheDocument();
  });

  it('says it has no answer, still shows what the search found, and keeps the question', async () => {
    const input = await open('bill printer makes the shop smell of coffee');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('I have no answer to this yet.')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Ask us on WhatsApp' })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => url === '/api/help/questions')).toBe(true));
  });

  it('shows the ready answers without a word when the AI is off, slow or broken, and Enter then opens the first', async () => {
    ai = async () => ({ state: 'off' });
    const input = await open('bill is not printing today evening');
    const first = screen.getAllByRole('option')[0].textContent;
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(screen.queryByText('Looking for the best answer…')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('I have no answer to this yet.')).not.toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('heading', { level: 3, name: first })).toBeInTheDocument();
    expect(asks()).toHaveLength(1);
  });

  it('is not asked for a question that is known, for one that was chosen with the arrows, and while typing', async () => {
    const input = await open('bill is not printing today evening');
    expect(asks()).toEqual([]);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('article')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the questions' }));
    await type('How do I add a cashier or waiter?');
    expect(screen.queryByRole('button', { name: 'Find the answer' })).not.toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('heading', { level: 3, name: 'How do I add a cashier or waiter?' })).toBeInTheDocument();
    expect(asks()).toEqual([]);
  });

  it('forgets an answer that comes after the person typed on', async () => {
    let answer;
    ai = () => new Promise((done) => { answer = () => done({ state: 'found', id: 'kot-not-printing' }); });
    const input = await open('chef gets no paper from the machine');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('Looking for the best answer…')).toBeInTheDocument();
    await waitFor(() => expect(answer).toBeDefined());
    await type('chef gets no paper from the machine today');
    expect(screen.queryByText('Looking for the best answer…')).not.toBeInTheDocument();
    await act(async () => { answer(); });
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });
});
