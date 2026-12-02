// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import DialogHeader from './DialogHeader';
import FormDialog from './FormDialog';
import ConfirmDialog from './ConfirmDialog';
import WeightDialog from '../components/WeightDialog';

// FIX9: every pop-up has the shared title row with an X (Close) in the top-right corner that does what Cancel / Close does.
const inEnglish = (ui) => render(<I18nProvider initialLang="en">{ui}</I18nProvider>);
const headerX = (heading) => within(heading.closest('.pos-dialog-header')).getByRole('button', { name: 'Close' });

afterEach(() => cleanup());

describe('Close X on every pop-up (FIX9)', () => {
  it('the shared title row shows the title with its id and an X that calls onClose', () => {
    const onClose = vi.fn();
    inEnglish(<DialogHeader id="x-title" title="Stock history" onClose={onClose} />);
    const heading = screen.getByRole('heading', { name: 'Stock history' });
    expect(heading).toHaveAttribute('id', 'x-title');
    fireEvent.click(headerX(heading));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the title row without onClose has no X', () => {
    inEnglish(<DialogHeader title="Note" />);
    expect(screen.getByRole('heading', { name: 'Note' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('form pop-up: the X cancels and does not submit', () => {
    const onCancel = vi.fn();
    const onSubmit = vi.fn();
    inEnglish(<FormDialog open title="Add item" submitLabel="Save" onCancel={onCancel} onSubmit={onSubmit}><input aria-label="Name" /></FormDialog>);
    const dialog = screen.getByRole('dialog', { name: 'Add item' });
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    fireEvent.click(headerX(within(dialog).getByRole('heading', { name: 'Add item' })));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('form pop-up still cancels on Esc', () => {
    const onCancel = vi.fn();
    const onSubmit = vi.fn();
    inEnglish(<FormDialog open title="Add item" submitLabel="Save" onCancel={onCancel} onSubmit={onSubmit}><input aria-label="Name" /></FormDialog>);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('read-only pop-up with one Close button: the X closes it too', () => {
    const onCancel = vi.fn();
    const onSubmit = vi.fn();
    inEnglish(<FormDialog open size="wide" hideCancel title="History" submitLabel="Close" onCancel={onCancel} onSubmit={onSubmit}>x</FormDialog>);
    const dialog = screen.getByRole('dialog', { name: 'History' });
    expect(within(dialog).getAllByRole('button', { name: 'Close' })).toHaveLength(2);
    expect(within(dialog).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    fireEvent.click(headerX(within(dialog).getByRole('heading', { name: 'History' })));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('confirm pop-up: the X cancels and does not confirm', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    inEnglish(<ConfirmDialog open title="Delete Tea?" message="This cannot be undone." confirmLabel="Delete" danger onConfirm={onConfirm} onCancel={onCancel} />);
    const dialog = screen.getByRole('dialog', { name: 'Delete Tea?' });
    fireEvent.click(headerX(within(dialog).getByRole('heading', { name: 'Delete Tea?' })));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('closed pop-ups show nothing', () => {
    inEnglish(
      <>
        <FormDialog open={false} title="Add item" onCancel={() => {}} onSubmit={() => {}}>x</FormDialog>
        <ConfirmDialog open={false} title="Delete Tea?" onConfirm={() => {}} onCancel={() => {}} />
      </>
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  });

  it('How much? window: the X cancels and adds nothing', () => {
    const onCancel = vi.fn();
    const onAdd = vi.fn();
    inEnglish(<WeightDialog item={{ id: 5, name: 'Milk', sellUnit: 'litre' }} onCancel={onCancel} onAdd={onAdd} />);
    fireEvent.click(headerX(screen.getByRole('heading', { name: 'Milk - How much?' })));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('sticky header CSS avoids negative top margin that overlaps the first row (FIX12)', () => {
    const css = readFileSync(resolve(__dirname, '../theme.css'), 'utf8');
    expect(css).toContain('.pos-dialog:has(> .pos-dialog-header) { padding-top: 0; }');
    expect(css).not.toMatch(/\.pos-dialog-header\s*\{[^}]*margin:\s*-\d/);
  });

  it('theme matches .btn-outline-primary to app green and compacts phone header (UX3)', () => {
    const css = readFileSync(resolve(__dirname, '../theme.css'), 'utf8');
    expect(css).toMatch(/\.btn-outline-primary\s*\{[^}]*--pos-accent/);
    expect(css).toMatch(/@media\s*\(max-width:\s*640px\)\s*\{[^}]*\.pos-header\s*\{/);
  });

  it('theme defines shared stacked phone cards rule .pos-cards-table below 768px (UX5)', () => {
    const css = readFileSync(resolve(__dirname, '../theme.css'), 'utf8');
    expect(css).toContain('.pos-card.pos-cards-wrap');
    expect(css).toContain('.pos-cards-table td[data-label]::before');
  });
});
