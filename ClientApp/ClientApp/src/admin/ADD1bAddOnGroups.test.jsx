// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import AddOnGroupsDialog from './AddOnGroupsDialog';
import MenuOptionsDialog from './MenuOptionsDialog';

// ADD1b (Mahesh, 10 Dec): add-on groups on the Menu page and ticked per dish under Sizes & extras.
const TOPPINGS = {
  id: 3, name: 'Toppings', minChoices: 0, maxChoices: 3, isAvailable: true, usedBy: 2, menuItemIds: [10, 11],
  choices: [{ id: 31, name: 'Olives', price: 20, isAvailable: true, sizePrices: [{ size: 'Large', price: 40 }] }],
};
const CRUST = {
  id: 4, name: 'Crust', minChoices: 1, maxChoices: 1, isAvailable: true, usedBy: 0, menuItemIds: [],
  choices: [{ id: 41, name: 'Thin', price: 0, isAvailable: true, sizePrices: [] }],
};

function mockApi({ groups = [TOPPINGS, CRUST], answer = { ok: true, status: 200, json: async () => ({}) } } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method || 'GET';
    calls.push({ url, method, body: options.body ? JSON.parse(options.body) : null });
    if (method !== 'GET') return answer;
    if (url === '/api/admin/menu/addon-groups') return { ok: true, status: 200, json: async () => groups };
    if (/^\/api\/admin\/menu\/items\/\d+\/options$/.test(url)) {
      return { ok: true, status: 200, json: async () => ({ variants: [], addOns: [], groups: [] }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderGroups = (onClose = vi.fn()) => {
  render(<I18nProvider><ToastProvider><AddOnGroupsDialog open onClose={onClose} /></ToastProvider></I18nProvider>);
  return onClose;
};

const renderDish = (item, onClose = vi.fn()) => {
  render(<I18nProvider><ToastProvider><MenuOptionsDialog item={item} onClose={onClose} /></ToastProvider></I18nProvider>);
  return onClose;
};

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ADD1b add-on groups on the Menu page', () => {
  it('lists the groups with their rule, choices and how many dishes use them', async () => {
    mockApi();
    renderGroups();
    expect(await screen.findByText('Toppings', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Up to 3 · Olives · Dishes: 2')).toBeInTheDocument();
    expect(screen.getByText('Choose 1 · Thin · Dishes: 0')).toBeInTheDocument();
  });

  it('makes a group with a price per size and sends it', async () => {
    const calls = mockApi({ groups: [], answer: { ok: true, status: 201, json: async () => ({}) } });
    renderGroups();
    expect(await screen.findByText('No add-on groups yet. Tap + New group to make one.', {}, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ New group' }));
    type('Group name', 'Toppings');
    type('Min choices', '0');
    type('Max choices', '3');
    type('Size names (optional)', 'Regular, Large, large');
    type('Choice 1: name', 'Olives');
    type('Choice 1: price', '20');
    type('Choice 1: Large price', '40');
    fireEvent.click(screen.getByRole('button', { name: '+ Add choice' }));
    type('Choice 2: name', 'Corn');
    type('Choice 2: price', '20');
    expect(screen.getByLabelText('Choice 2: Regular price')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await vi.waitFor(() => expect(calls.find((c) => c.method === 'POST')).toEqual({
      url: '/api/admin/menu/addon-groups', method: 'POST',
      body: {
        name: 'Toppings', minChoices: 0, maxChoices: 3, isAvailable: true,
        choices: [
          { id: null, name: 'Olives', price: 20, isAvailable: true, sizePrices: [{ size: 'Large', price: 40 }] },
          { id: null, name: 'Corn', price: 20, isAvailable: true, sizePrices: [] },
        ],
      },
    }));
    expect(await screen.findByRole('button', { name: '+ New group' })).toBeInTheDocument();
  });

  it('refuses an empty name, Max under Min and a bad price before sending', async () => {
    const calls = mockApi({ groups: [] });
    renderGroups();
    fireEvent.click(await screen.findByRole('button', { name: '+ New group' }, { timeout: 5000 }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Enter a group name.')).toBeInTheDocument();

    type('Group name', 'Crust');
    type('Min choices', '2');
    type('Max choices', '1');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Min is 0 to 20, Max is 1 to 20, and Max must be at least Min.')).toBeInTheDocument();

    type('Min choices', '1');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Add at least one choice, each with a name.')).toBeInTheDocument();

    type('Choice 1: name', 'Thin');
    type('Choice 1: price', '-5');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Enter each price as a number, like 30 or 12.50.')).toBeInTheDocument();
    expect(calls.some((c) => c.method !== 'GET')).toBe(false);
  });

  it('shows the server message when the name is taken', async () => {
    mockApi({
      groups: [],
      answer: { ok: false, status: 400, json: async () => ({ errors: { name: ['There is already a group called Crust.'] } }) },
    });
    renderGroups();
    fireEvent.click(await screen.findByRole('button', { name: '+ New group' }, { timeout: 5000 }));
    type('Group name', 'Crust');
    type('Choice 1: name', 'Thin');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('There is already a group called Crust.')).toBeInTheDocument();
  });

  it('edits a group and keeps its choice ids and size prices', async () => {
    const calls = mockApi({ answer: { ok: true, status: 200, json: async () => TOPPINGS } });
    renderGroups();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Toppings' }, { timeout: 5000 }));
    expect(screen.getByLabelText('Size names (optional)')).toHaveValue('Large');
    expect(screen.getByLabelText('Choice 1: Large price')).toHaveValue('40');
    type('Max choices', '2');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await vi.waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toEqual({
      url: '/api/admin/menu/addon-groups/3', method: 'PUT',
      body: {
        name: 'Toppings', minChoices: 0, maxChoices: 2, isAvailable: true,
        choices: [{ id: 31, name: 'Olives', price: 20, isAvailable: true, sizePrices: [{ size: 'Large', price: 40 }] }],
      },
    }));
  });

  it('asks before deleting and says how many dishes use the group', async () => {
    const calls = mockApi({ answer: { ok: true, status: 204, json: async () => ({}) } });
    renderGroups();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Toppings' }, { timeout: 5000 }));
    expect(screen.getByText('It is on 2 dishes and will be taken off them. Past bills keep their text and prices.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete group' }));
    await vi.waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.url).toBe('/api/admin/menu/addon-groups/3'));
  });
});

describe('ADD1b add-on groups ticked on a dish', () => {
  it('ticks a group and saves the dish groups after its sizes and extras', async () => {
    const calls = mockApi();
    const onClose = renderDish({ id: 12, name: 'Farmhouse' });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Crust · Choose 1' }, { timeout: 5000 }));
    expect(screen.getByRole('checkbox', { name: 'Toppings · Up to 3' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.url))
      .toEqual(['/api/admin/menu/items/12/options', '/api/admin/menu/items/12/addon-groups']);
    expect(calls.at(-1).body).toEqual({ groupIds: [4] });
  });

  it('shows the groups a dish already has and sends no group change when nothing changed', async () => {
    const calls = mockApi();
    const onClose = renderDish({ id: 10, name: 'Margherita' });
    expect(await screen.findByRole('checkbox', { name: 'Toppings · Up to 3' }, { timeout: 5000 })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.url)).toEqual(['/api/admin/menu/items/10/options']);
  });

  it('tells where to make groups when there are none', async () => {
    mockApi({ groups: [] });
    renderDish({ id: 12, name: 'Farmhouse' });
    expect(await screen.findByText('No add-on groups yet. Make them with Manage add-on groups on the Menu page.', {}, { timeout: 5000 }))
      .toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
