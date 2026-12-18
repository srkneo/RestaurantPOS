// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import AppFooter from './AppFooter';
import GuideRedirect, { GUIDE_URL } from './GuideRedirect';

// GUIDE1 (Mahesh, 18 Dec 2026): the footer links to the public user guide, and /guide opens it.
vi.mock('./about', () => ({
  loadAbout: async () => ({ version: '2.6.1', companyName: 'Vyom Solutions', phone: '' }),
  telLink: (p) => `tel:${p}`,
  versionText: (v) => `v${v}`,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GUIDE1', () => {
  it('the footer has a User guide link to the public guide', async () => {
    render(<MemoryRouter><I18nProvider initialLang="en"><AppFooter /></I18nProvider></MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'User guide' })).toHaveAttribute('href', '/api/public/guide');
  });

  it('/guide opens the guide and keeps the business type', () => {
    window.history.pushState({}, '', '/guide?type=cafe');
    const go = vi.fn();
    render(<GuideRedirect go={go} />);
    expect(go).toHaveBeenCalledWith(`${GUIDE_URL}?type=cafe`);
  });

  it('negative: the guide link is not the old in-app Help page', async () => {
    render(<MemoryRouter><I18nProvider initialLang="en"><AppFooter /></I18nProvider></MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Help' })).toHaveAttribute('href', '/help');
  });
});
