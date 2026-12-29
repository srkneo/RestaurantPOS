// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { clearAbout } from '../about/about';
import { CapabilityProvider } from '../CapabilityContext';
import { I18nProvider } from '../i18n/I18nContext';
import HelpBox, { openHelp } from './HelpBox';

vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { roles: ['admin'] } }) }));
beforeEach(() => {
  localStorage.clear();
  clearAbout();
  const answers = { '/api/me/capabilities': { capabilities: ['tables'] }, '/api/licence/status': { required: false }, '/api/about': { version: '3.2.6', phone: '+91 98765 43210', whatsApp: null } };
  vi.stubGlobal('fetch', vi.fn(async (url) => (answers[url] ? { ok: true, json: async () => answers[url] } : { ok: false, json: async () => ({}) })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('HELPTYPE1: "how do i" shows questions; words that nobody knows still offer the usual questions, and one tap opens the answer', async () => {
  render(<I18nProvider initialLang="en"><MemoryRouter initialEntries={['/orders']}><CapabilityProvider><HelpBox /></CapabilityProvider></MemoryRouter></I18nProvider>);
  fireEvent(window, new Event('pos-help'));
  openHelp();
  const box = await screen.findByRole('combobox');
  const type = (value) => fireEvent.change(box, { target: { value } });
  await screen.findAllByRole('option');
  type('how do i');
  expect(screen.getAllByRole('option').length).toBeGreaterThan(2);
  expect(screen.queryByText('I have no answer to this yet.')).toBeNull();
  type('qwrtzz');
  expect(screen.getByText('I have no answer to this yet.')).toBeInTheDocument();
  const usual = document.querySelectorAll('.help-often button');
  expect(usual.length).toBeGreaterThan(1);
  const name = usual[0].textContent;
  fireEvent.click(usual[0]);
  expect(await screen.findByRole('heading', { name })).toBeInTheDocument();
});
