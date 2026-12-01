// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import RequireLicence from './RequireLicence';

// FIX11: the Licence page only on a shop PC. On the cloud server (status says required: false) the address goes to the start page.
// When the status cannot be read the page stays reachable, so a shop PC never loses it.
const status = (body, ok = true, code = 200) => ({ ok, status: code, json: async () => body });

function answer(response) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    calls.push(url);
    return response;
  }));
  return calls;
}

const renderAt = () => render(
  <MemoryRouter initialEntries={['/admin/licence']}>
    <Routes>
      <Route path="/" element={<p>Start page</p>} />
      <Route path="/admin/licence" element={<RequireLicence><p>Licence page</p></RequireLicence>} />
    </Routes>
  </MemoryRouter>
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Licence route', () => {
  it('shows the Licence page on a shop PC', async () => {
    const calls = answer(status({ state: 'Active', locked: false, required: true, message: 'Licence active.' }));
    renderAt();
    expect(await screen.findByText('Licence page')).toBeInTheDocument();
    expect(screen.queryByText('Start page')).not.toBeInTheDocument();
    expect(calls).toEqual(['/api/licence/status']);
  });

  it('goes to the start page on the cloud server', async () => {
    answer(status({ state: 'Active', locked: false, required: false, message: 'Licence not required.' }));
    renderAt();
    expect(await screen.findByText('Start page')).toBeInTheDocument();
    expect(screen.queryByText('Licence page')).not.toBeInTheDocument();
  });

  it('keeps the Licence page when the status answers 500', async () => {
    answer(status({ message: 'Server error' }, false, 500));
    renderAt();
    expect(await screen.findByText('Licence page')).toBeInTheDocument();
    expect(screen.queryByText('Start page')).not.toBeInTheDocument();
  });

  it('keeps the Licence page when the status cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    renderAt();
    expect(await screen.findByText('Licence page')).toBeInTheDocument();
    expect(screen.queryByText('Start page')).not.toBeInTheDocument();
  });

  it('keeps the Licence page when an old server answers without a required field', async () => {
    answer(status({ state: 'Active', locked: false, message: 'Licence active.' }));
    renderAt();
    expect(await screen.findByText('Licence page')).toBeInTheDocument();
  });

  it('shows nothing while the answer is on its way', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    renderAt();
    expect(screen.queryByText('Licence page')).not.toBeInTheDocument();
    expect(screen.queryByText('Start page')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/licence/status');
  });
});
