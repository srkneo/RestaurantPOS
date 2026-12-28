// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import HomeLink, { homePage } from './HomeLink.jsx';

const who = vi.hoisted(() => ({ roles: ['cashier'], keys: null }));
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { roles: who.roles } }) }));
vi.mock('../CapabilityContext', async (original) => ({ ...(await original()), useCapabilities: () => ({ keys: who.keys, has: (k) => who.keys === null || who.keys.includes(k) }) }));
afterEach(() => { cleanup(); who.roles = ['cashier']; who.keys = null; });

function Till() {
  const [typed, setTyped] = useState('');
  return <input aria-label="Search menu" value={typed} onChange={(e) => setTyped(e.target.value)} />;
}
const show = (start) => render(
  <MemoryRouter initialEntries={[start]}>
    <HomeLink><span>Asha Tea</span></HomeLink>
    <Routes><Route path="/pos" element={<Till />} /><Route path="/retail/billing" element={<p>Grocery counter</p>} /><Route path="*" element={<p>Another page</p>} /></Routes>
  </MemoryRouter>,
);
const tap = () => fireEvent.click(screen.getByText('Asha Tea'));

describe('HOME1 a tap on the name of the shop', () => {
  it('opens the POS from any other page', () => {
    show('/admin/menu');
    tap();
    expect(screen.getByLabelText('Search menu')).toBeInTheDocument();
  });

  it('keeps what is typed when the POS is already open', () => {
    show('/pos');
    fireEvent.change(screen.getByLabelText('Search menu'), { target: { value: 'chai' } });
    tap();
    expect(screen.getByLabelText('Search menu')).toHaveValue('chai');
  });

  it('opens the grocery counter in a grocery-only store', () => {
    who.keys = ['retail'];
    show('/admin/store');
    tap();
    expect(screen.getByText('Grocery counter')).toBeInTheDocument();
  });

  it('knows the first page of each person', () => {
    const all = { keys: null, has: () => true };
    expect(['platform', 'admin', 'manager', 'cashier', 'waiter', 'kitchen'].map((r) => homePage([r], all))).toEqual(['/platform', '/pos', '/pos', '/pos', '/pos', '/kitchen']);
    expect(homePage([], all)).toBe('/');
  });
});
