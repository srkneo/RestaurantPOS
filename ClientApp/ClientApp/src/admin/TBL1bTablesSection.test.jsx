// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import TablesPage from './TablesPage';

// TBL1b (Mahesh, 13 Dec 2026): the owner gives each table a floor or section for the table view.
const TABLES = [
  { id: 1, tableNumber: '1', isActive: true, sortOrder: 1, used: true, section: 'Ground Floor' },
  { id: 2, tableNumber: '2', isActive: true, sortOrder: 2, used: false, section: null },
];

function mockApi(write = { ok: true, status: 200, json: async () => ({}) }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method) return write;
    return { ok: true, status: 200, json: async () => TABLES };
  }));
  return calls;
}

const renderPage = () => render(<MemoryRouter><I18nProvider initialLang="en"><ToastProvider><TablesPage /></ToastProvider></I18nProvider></MemoryRouter>);
const rowOf = async (number) => (await screen.findAllByRole('row')).find((r) => within(r).queryByText(number, { selector: 'td.fw-semibold' }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Tables page: floor or section', () => {
  it('shows the section of each table', async () => {
    mockApi();
    renderPage();
    const row = await rowOf('1');
    expect(within(row).getByText('Ground Floor')).toBeInTheDocument();
    expect(row.querySelector('[data-label="Floor or section"]')).toBeInTheDocument();
  });

  it('adds a table with a section, trimmed, and offers the sections already used', async () => {
    const calls = mockApi({ ok: true, status: 201, json: async () => ({}) });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Add table' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('datalist option[value="Ground Floor"]')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Table number or name'), { target: { value: 'P1' } });
    fireEvent.change(within(dialog).getByLabelText('Floor or section'), { target: { value: '  Party Hall ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Table saved.')).toBeInTheDocument();
    const post = calls.find((c) => c.options?.method === 'POST');
    expect(JSON.parse(post.options.body)).toEqual({ tableNumber: 'P1', sortOrder: 3, isActive: true, section: 'Party Hall' });
  });

  it('keeps the section when editing, and emptying it sends no section (negative)', async () => {
    const calls = mockApi();
    renderPage();
    fireEvent.click(within(await rowOf('1')).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    const box = within(dialog).getByLabelText('Floor or section');
    expect(box).toHaveValue('Ground Floor');
    expect(box).toHaveAttribute('maxLength', '40');
    fireEvent.change(box, { target: { value: '   ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Table saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.options?.method === 'PUT');
    expect(JSON.parse(put.options.body)).toEqual({ tableNumber: '1', sortOrder: 1, isActive: true });
  });

  it('shows the server error under the section box (negative)', async () => {
    mockApi({ ok: false, status: 400, json: async () => ({ errors: { section: ['Enter a floor or section name of up to 40 characters.'] } }) });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Add table' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Table number or name'), { target: { value: 'X' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter a floor or section name of up to 40 characters.')).toBeInTheDocument();
  });
});
