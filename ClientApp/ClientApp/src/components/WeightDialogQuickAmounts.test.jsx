// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import WeightDialog from './WeightDialog';

afterEach(() => cleanup());

const CARDAMOM = { id: 10, name: 'Elaichi', price: 1200, sellUnit: 'kg' };
const CHAAS = { id: 11, name: 'Chaas', price: 60, sellUnit: 'litre' };

const renderDialog = (props) => render(
  <I18nProvider>
    <WeightDialog onCancel={vi.fn()} onAdd={vi.fn()} {...props} />
  </I18nProvider>
);

describe('WT3 WeightDialog quick amounts', () => {
  it('falls back to 250, 500, 1000 when settings are empty or missing', () => {
    renderDialog({ item: CARDAMOM, quickAmountsKg: null });
    expect(screen.getByRole('button', { name: '250 g' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '500 g' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 kg' })).toBeInTheDocument();

    cleanup();
    renderDialog({ item: CHAAS, quickAmountsLitre: [] });
    expect(screen.getByRole('button', { name: '250 ml' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '500 ml' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 L' })).toBeInTheDocument();
  });

  it('renders sorted custom quick buttons from settings and adds amount in kg/L', () => {
    const onAdd = vi.fn();
    renderDialog({ item: CARDAMOM, quickAmountsKg: [150, 5, 1000], onAdd });
    const buttons = screen.getAllByRole('button').map((b) => b.textContent).filter((text) => text !== '×');
    expect(buttons).toEqual(['5 g', '150 g', '1 kg', 'Add', 'Cancel']);

    fireEvent.click(screen.getByRole('button', { name: '5 g' }));
    expect(onAdd).toHaveBeenCalledWith(0.005);

    fireEvent.click(screen.getByRole('button', { name: '150 g' }));
    expect(onAdd).toHaveBeenCalledWith(0.15);
  });

  it('renders custom ml/L buttons for items sold by litre', () => {
    const onAdd = vi.fn();
    renderDialog({ item: CHAAS, quickAmountsLitre: [200, 500, 1500], onAdd });
    expect(screen.getByRole('button', { name: '200 ml' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '500 ml' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1.5 L' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '1.5 L' }));
    expect(onAdd).toHaveBeenCalledWith(1.5);
  });
});
