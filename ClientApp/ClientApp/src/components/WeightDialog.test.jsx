// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import WeightDialog, { measureText } from './WeightDialog';

afterEach(() => cleanup());

const PANEER = { id: 4, name: 'Paneer', price: 400, sellUnit: 'kg' };
const CHAAS = { id: 5, name: 'Chaas', price: 60, sellUnit: 'litre' };

const open = (item, onAdd = vi.fn(), onCancel = vi.fn()) => {
  const view = render(<I18nProvider><WeightDialog item={item} onAdd={onAdd} onCancel={onCancel} /></I18nProvider>);
  return { onAdd, onCancel, view };
};

describe('measureText', () => {
  it('shows grams and ml below 1, kg and L from 1', () => {
    expect(measureText(0.25, 'kg')).toBe('250 g');
    expect(measureText(0.5, 'litre')).toBe('500 ml');
    expect(measureText(1, 'kg')).toBe('1 kg');
    expect(measureText(1.5, 'litre')).toBe('1.5 L');
    expect(measureText(0.3333, 'kg')).toBe('333 g');
  });
});

describe('Weight dialog', () => {
  it('shows nothing when no item is being weighed', () => {
    const { view } = open(null);
    expect(view.container).toBeEmptyDOMElement();
  });

  it('adds a quick amount in one tap', () => {
    const { onAdd } = open(PANEER);
    expect(screen.getByRole('dialog', { name: 'Paneer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '250 g' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 kg' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '500 g' }));
    expect(onAdd).toHaveBeenCalledWith(0.5);
  });

  it('offers ml and L for items sold by the litre', () => {
    open(CHAAS);
    expect(screen.getByRole('button', { name: '250 ml' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '500 ml' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 L' })).toBeInTheDocument();
  });

  it('adds a typed amount', () => {
    const { onAdd } = open(PANEER);
    fireEvent.change(screen.getByLabelText('Amount in kg'), { target: { value: '1.25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).toHaveBeenCalledWith(1.25);
  });

  it('refuses zero or more than 100', () => {
    const { onAdd } = open(CHAAS);
    fireEvent.change(screen.getByLabelText('Amount in litre'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('Enter more than 0 and at most 100')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Amount in litre'), { target: { value: '101' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('cancels', () => {
    const { onCancel } = open(PANEER);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('Weight dialog looks like a window', () => {
  it('dialog sits inside an element with class pos-overlay, and the dialog itself has class pos-dialog and aria-modal="true"', () => {
    open(PANEER);
    expect(screen.getByRole('dialog', { name: 'Paneer' })).toHaveClass('pos-dialog');
    expect(screen.getByRole('dialog', { name: 'Paneer' })).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('dialog', { name: 'Paneer' }).closest('.pos-overlay')).toBeInTheDocument();
  });

  it('the title is a level 2 heading with text "Paneer - How much?"', () => {
    open(PANEER);
    expect(screen.getByRole('heading', { level: 2, name: 'Paneer - How much?' })).toBeInTheDocument();
  });

  it('the three quick buttons (250 g, 500 g, 1 kg) have class btn; Add has class btn-primary; Cancel has class btn-outline-secondary', () => {
    open(PANEER);
    expect(screen.getByRole('button', { name: '250 g' })).toHaveClass('btn');
    expect(screen.getByRole('button', { name: '500 g' })).toHaveClass('btn');
    expect(screen.getByRole('button', { name: '1 kg' })).toHaveClass('btn');
    expect(screen.getByRole('button', { name: 'Add' })).toHaveClass('btn-primary');
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveClass('btn-outline-secondary');
  });

  it('the amount input (getByLabelText("Amount in kg")) has class form-control and inputMode decimal', () => {
    open(PANEER);
    expect(screen.getByLabelText('Amount in kg')).toHaveClass('form-control');
    expect(screen.getByLabelText('Amount in kg')).toHaveAttribute('inputMode', 'decimal');
  });

  it('typing 0 and clicking Add shows "Enter more than 0 and at most 100" in an element with role alert, and onAdd is not called. Same for 101 and for an empty box', () => {
    const { onAdd } = open(PANEER);
    fireEvent.change(screen.getByLabelText('Amount in kg'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter more than 0 and at most 100');
    expect(onAdd).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Amount in kg'), { target: { value: '101' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter more than 0 and at most 100');
    expect(onAdd).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Amount in kg'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter more than 0 and at most 100');
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('typing 0.75 and clicking Add calls onAdd with 0.75 once', () => {
    const { onAdd } = open(PANEER);
    fireEvent.change(screen.getByLabelText('Amount in kg'), { target: { value: '0.75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).toHaveBeenCalledWith(0.75);
  });

  it('pressing Escape on the dialog calls onCancel once and onAdd is not called', () => {
    const { onCancel, onAdd } = open(PANEER);
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Paneer' }), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('for CHAAS the quick buttons read 250 ml, 500 ml, 1 L and the label is "Amount in litre"', () => {
    open(CHAAS);
    expect(screen.getByRole('button', { name: '250 ml' })).toHaveClass('btn');
    expect(screen.getByRole('button', { name: '500 ml' })).toHaveClass('btn');
    expect(screen.getByRole('button', { name: '1 L' })).toHaveClass('btn');
    expect(screen.getByLabelText('Amount in litre')).toHaveClass('form-control');
  });
});
