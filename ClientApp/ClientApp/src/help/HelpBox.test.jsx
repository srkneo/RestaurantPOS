// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { clearAbout } from '../about/about';
import { CapabilityProvider } from '../CapabilityContext';
import { I18nProvider } from '../i18n/I18nContext';
import HelpBox, { HelpButton, openHelp } from './HelpBox';
import { cleanQuestion, supportLink } from './helpMessage';

let signedIn;
vi.mock('../AuthContext', () => ({ useAuth: () => signedIn }));
const RESTAURANT = ['tables', 'kitchen-screen', 'stock', 'loyalty', 'tokens'];
const ABOUT = { version: '3.2.3', phone: '+91 98765 43210', whatsApp: '9876543210' };
let about;
let capabilities;

function Where() {
  return <p data-testid="path">{useLocation().pathname}</p>;
}
const show = (roles = ['admin'], { path = '/orders', lang = 'en', user = { roles } } = {}) => {
  signedIn = { user };
  return render(
    <I18nProvider initialLang={lang}>
      <MemoryRouter initialEntries={[path]}>
        <CapabilityProvider>
          <HelpButton />
          <button type="button">Other</button>
          <Where />
          <HelpBox />
        </CapabilityProvider>
      </MemoryRouter>
    </I18nProvider>,
  );
};
const box = () => screen.findByRole('combobox', { name: 'Ask a question about the software' });
const type = async (text) => { const input = await box(); fireEvent.change(input, { target: { value: text } }); return input; };
const online = (value) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);

beforeEach(() => {
  localStorage.clear();
  clearAbout();
  about = ABOUT;
  capabilities = RESTAURANT;
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const body = { '/api/me/capabilities': { capabilities }, '/api/licence/status': { required: false }, '/api/about': about }[url];
    return body ? { ok: true, json: async () => body } : { ok: false, json: async () => ({}) };
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('HELP1 Help box', () => {
  it('opens with the button, shows the questions of the page, and Esc gives the cursor back', async () => {
    show();
    const button = screen.getByRole('button', { name: 'Help: ask a question (Alt+H)' });
    button.focus();
    fireEvent.click(button);
    const input = await box();
    expect(input).toHaveFocus();
    expect(await screen.findByText('Often asked on this page')).toBeInTheDocument();
    expect(await screen.findAllByRole('option')).toHaveLength(6);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('works with the keyboard only: Alt+H, type, arrows, Enter, open the page', async () => {
    show();
    screen.getByRole('button', { name: 'Other' }).focus();
    expect(fireEvent.keyDown(document.activeElement, { key: 'h', code: 'KeyH', altKey: true })).toBe(false); // the browser does nothing with it
    const input = await type('how do i add staff');
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('How do I add a cashier or waiter?'));
    expect(screen.getAllByRole('option').length).toBeLessThanOrEqual(5);
    expect(input).toHaveAttribute('aria-activedescendant', 'help-q-0');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');
    const question = screen.getAllByRole('option')[0].textContent;
    fireEvent.keyDown(input, { key: 'Enter' });
    const heading = await screen.findByRole('heading', { level: 3, name: question });
    await waitFor(() => expect(heading).toHaveFocus());
    const steps = within(screen.getByRole('article')).getAllByRole('listitem');
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(steps.at(-1)).toHaveTextContent(/^You see: /);
    fireEvent.click(screen.getByRole('button', { name: 'Open Staff' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/admin/staff');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Opened again on the new page: the same answer, to read the steps next to the page.
    act(() => openHelp());
    expect(await screen.findByRole('heading', { level: 3, name: question })).toBeInTheDocument();
  });

  it('keeps the keys to itself: the page behind hears nothing, Tab stays inside', async () => {
    const page = vi.fn();
    window.addEventListener('keydown', page);
    show();
    act(() => openHelp());
    const input = await box();
    await screen.findAllByRole('option');
    page.mockClear();
    fireEvent.keyDown(input, { key: 'F8' });
    fireEvent.keyDown(input, { key: 'x' });
    expect(page).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Help' });
    const first = dialog.querySelector('button, input');
    first.focus();
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    window.removeEventListener('keydown', page);
  });

  it('asks for help when nothing is found: only the question, the page and the version go to WhatsApp', async () => {
    show();
    act(() => openHelp());
    await screen.findAllByRole('option');
    await type('write a poem for 9876543210 or a@b.in');
    expect(await screen.findByText('I have no answer to this yet.')).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: 'Ask us on WhatsApp' });
    const [address, text] = link.getAttribute('href').split('?text=');
    expect(address).toBe('https://wa.me/919876543210');
    expect(decodeURIComponent(text)).toBe('Question about the POS: write a poem for or\nPage: Orders\nVersion: v3.2.3');
    expect(screen.getByRole('link', { name: 'Call +91 98765 43210' })).toHaveAttribute('href', 'tel:+919876543210');
  });

  it('shows only the phone without internet, and nothing when no number is set up', async () => {
    online(false);
    const first = show();
    act(() => openHelp());
    await screen.findAllByRole('option');
    await type('write a poem');
    expect(await screen.findByRole('link', { name: /^Call / })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ask us on WhatsApp' })).not.toBeInTheDocument();
    first.unmount();
    online(true);
    clearAbout();
    about = { version: '3.2.3' };
    show();
    act(() => openHelp());
    await screen.findAllByRole('option');
    await type('write a poem');
    await screen.findByText('I have no answer to this yet.');
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/about'));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('asks if it helped: Yes says thanks, No shows other answers and the support line', async () => {
    show();
    act(() => openHelp());
    await screen.findAllByRole('option');
    await type('bill is not printing');
    fireEvent.click((await screen.findAllByRole('option'))[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
    expect(screen.getByRole('status')).toHaveTextContent('Good. Thank you.');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the questions' }));
    fireEvent.click((await screen.findAllByRole('option'))[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'No' }));
    expect(await screen.findByText('Maybe one of these?')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Ask us on WhatsApp' })).toBeInTheDocument();
    const before = screen.getByRole('heading', { level: 3 }).textContent;
    fireEvent.click(within(screen.getByText('Maybe one of these?').parentElement).getAllByRole('listitem')[0].querySelector('button'));
    expect(screen.getByRole('heading', { level: 3 }).textContent).not.toBe(before);
  });

  it('a waiter gets no answer of the owner, and no button to a page that is closed', async () => {
    show(['waiter'], { path: '/tables' });
    act(() => openHelp());
    await screen.findAllByRole('option');
    await type('how do I add a waiter');
    await waitFor(() => expect(screen.queryByText('Often asked on this page')).not.toBeInTheDocument());
    screen.queryAllByRole('option').forEach((o) => expect(o).not.toHaveTextContent('How do I add a cashier or waiter?'));
  });

  it('speaks the language of the person', async () => {
    show(['admin'], { lang: 'gu' });
    act(() => openHelp());
    const input = await screen.findByRole('combobox', { name: 'સોફ્ટવેર વિશે સવાલ પૂછો' });
    await screen.findAllByRole('option');
    fireEvent.change(input, { target: { value: 'બિલ છપાતું નથી' } });
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent(/બિલ/));
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(within(await screen.findByRole('article')).getAllByRole('listitem')[0]).toHaveTextContent(/[\u0A80-\u0AFF]/);
  });

  it('is not there before sign-in, on the screen for the customer and on printouts', async () => {
    const first = show([], { user: null });
    act(() => openHelp());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    first.unmount();
    show(['cashier'], { path: '/retail/display' });
    act(() => openHelp());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is full screen on a phone, a panel on the right on a PC, and never on paper', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'help', 'HelpBox.css'), 'utf8');
    expect(css).toMatch(/@media \(max-width: \d{3}px\)[\s\S]*\.help-panel[^}]*width: 100/);
    expect(css).toMatch(/@media print[\s\S]*display: none/);
  });
});

describe('HELP1c what the Help box keeps', () => {
  const posts = () => fetch.mock.calls.filter(([url]) => url === '/api/help/questions').map(([, init]) => JSON.parse(init.body));

  it('keeps a question without an answer once, when Help is closed', async () => {
    show();
    act(() => openHelp());
    await screen.findAllByRole('option');
    const input = await type('write a poem for 9876543210');
    await screen.findByText('I have no answer to this yet.');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(posts()).toEqual([]);
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(posts()).toEqual([{ text: 'write a poem for', language: 'en', page: '/orders', answerId: null }]));
  });

  it('keeps no question that was answered, and with No the name of the answer', async () => {
    show();
    act(() => openHelp());
    await screen.findAllByRole('option');
    await type('bill is not printing');
    fireEvent.click((await screen.findAllByRole('option'))[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'No' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(posts()).toEqual([{ text: 'bill is not printing', language: 'en', page: '/orders', answerId: 'print-bill-not' }]));
  });

  it('shows an answer that the platform owner has just added', async () => {
    const usual = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (url) => (url === '/api/public/guide/help-answers'
      ? { ok: true, json: async () => ({ answers: [{ id: 'zebra-mode', q: { en: 'Is there a zebra mode?' }, words: 'stripes', steps: { en: ['Menu -> Zebra', 'You see: stripes.'] }, types: [] }] }) }
      : usual(url))));
    show();
    act(() => openHelp());
    await screen.findAllByRole('option');
    await type('zebra');
    fireEvent.click(await screen.findByRole('option', { name: 'Is there a zebra mode?' }));
    expect(within(await screen.findByRole('article')).getByText('Zebra').tagName).toBe('STRONG');
    localStorage.clear();
  });
});

describe('HELP1 text for the support line', () => {
  it('has no long number, no mail address and at most 200 letters', () => {
    expect(cleanQuestion('card 4111 1111 1111 1111 of  asha@x.in fails')).toBe('card of fails');
    expect(cleanQuestion('ગ્રાહક ૯૮૭૬૫૪૩૨૧૦ નું બિલ')).toBe('ગ્રાહક નું બિલ');
    expect(cleanQuestion('order 45 at table 7')).toBe('order 45 at table 7');
    expect(cleanQuestion('a'.repeat(300))).toHaveLength(200);
    expect(cleanQuestion(null)).toBe('');
    expect(supportLink('', 'x')).toBeNull();
  });
});
