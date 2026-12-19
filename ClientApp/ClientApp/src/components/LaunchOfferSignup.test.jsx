// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../AuthContext';
import { I18nProvider } from '../i18n/I18nContext';
import SignupPage from './SignupPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mockPlans(plans) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/signup/plans') return { ok: true, status: 200, json: async () => plans };
    return { ok: false, status: 401, json: async () => null };
  }));
}

const show = () => render(<MemoryRouter><I18nProvider><AuthProvider><SignupPage /></AuthProvider></I18nProvider></MemoryRouter>);

describe('LCH1b launch offer on the signup page', () => {
  it('shows the offer and the places left', async () => {
    mockPlans({ trialDays: 30, monthly: 500, yearly: 5000, signupOpen: true, launch: { places: 10, taken: 9, left: 1, monthly: 300, yearly: 3600 } });
    show();
    const note = await screen.findByRole('note');
    expect(note).toHaveTextContent('₹300 a month');
    expect(note).toHaveTextContent('1 places left');
  });

  it('shows no offer when every place is taken or signup is closed', async () => {
    mockPlans({ trialDays: 30, monthly: 500, yearly: 5000, signupOpen: true, launch: null });
    show();
    await screen.findByText(/30 days free/);
    expect(screen.queryByRole('note')).toBeNull();
    cleanup();
    mockPlans({ trialDays: 30, signupOpen: false, launch: { places: 10, taken: 2, left: 8, monthly: 300, yearly: 3600 } });
    show();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('note')).toBeNull();
  });
});
