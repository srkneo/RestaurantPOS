// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import LegalPage from './LegalPage';
import { LEGAL } from './legalText';

afterEach(cleanup);

const show = (kind) => render(<MemoryRouter><I18nProvider><LegalPage kind={kind} /></I18nProvider></MemoryRouter>);

describe('Legal pages', () => {
  it('shows the terms with every section and the draft note', () => {
    show('terms');
    expect(screen.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(LEGAL.terms.sections.length);
    expect(screen.getByRole('note')).toHaveTextContent('Draft for review');
  });

  it('LEGAL1 says who answers for taxes, that sales may not be hidden, and how records are kept', () => {
    show('terms');
    for (const name of ['Your taxes and legal duties are your responsibility', 'Honest records', 'How AllInOne POS protects your records',
      'Keeping and exporting records', 'Requests from authorities', 'Shop-PC (offline) edition and Windows app']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    expect(screen.getByText('hide or under-report sales').tagName).toBe('LI');
  });

  it('LEGAL1 has no empty section, old name or old price, and nothing left to fill in (neg)', () => {
    for (const { sections } of Object.values(LEGAL)) {
      for (const [heading, paragraphs] of sections) {
        const texts = paragraphs.flat();
        expect(texts.length, heading).toBeGreaterThan(0);
        expect(texts.every((text) => text.trim().length > 5), heading).toBe(true);
        expect(new Set(texts).size, heading).toBe(texts.length);
      }
    }
    const all = JSON.stringify(LEGAL);
    expect(all).not.toMatch(/RestaurantPOS|1,000|undefined/);
    expect(all).not.toMatch(/\[[A-Za-z ]+\]/);
  });

  it('shows the privacy policy', () => {
    show('privacy');
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeInTheDocument();
    expect(screen.getByText(/Digital Personal Data Protection Act/)).toBeInTheDocument();
  });
});
