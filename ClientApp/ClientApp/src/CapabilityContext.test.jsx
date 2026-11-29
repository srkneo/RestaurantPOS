// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { CapabilityProvider, useCapabilities, capabilityFor } from './CapabilityContext';

const auth = vi.hoisted(() => ({ value: { user: null } }));
vi.mock('./AuthContext', () => ({ useAuth: () => auth.value }));

const owner = { email: 'owner@pos.local', roles: ['admin'] };
const platform = { email: 'mahesh@pos.local', roles: ['platform'] };

function Probe() {
  const { has, loading } = useCapabilities();
  if (loading) return <p>checking</p>;
  return <p>{['tables', 'stock', 'reservations'].map((k) => `${k}:${has(k) ? 'on' : 'off'}`).join(' ')}</p>;
}

function stubFetch(impl) {
  const fn = vi.fn(impl);
  vi.stubGlobal('fetch', fn);
  return fn;
}

const answer = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const renderProbe = () => render(<CapabilityProvider><Probe /></CapabilityProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: null };
});

describe('CapabilityProvider (C8)', () => {
  it('asks the server once and switches off what the business does not have', async () => {
    auth.value = { user: owner };
    const fetchMock = stubFetch(answer(200, { capabilities: ['tables'] }));
    renderProbe();
    expect(await screen.findByText('tables:on stock:off reservations:off')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/me/capabilities');
  });

  it('an empty list switches everything off', async () => {
    auth.value = { user: owner };
    stubFetch(answer(200, { capabilities: [] }));
    renderProbe();
    expect(await screen.findByText('tables:off stock:off reservations:off')).toBeInTheDocument();
  });

  it('is checking until the server answers', async () => {
    auth.value = { user: owner };
    let resolve;
    stubFetch(() => new Promise((r) => { resolve = r; }));
    renderProbe();
    expect(screen.getByText('checking')).toBeInTheDocument();
    resolve({ ok: true, status: 200, json: async () => ({ capabilities: ['stock'] }) });
    expect(await screen.findByText('tables:off stock:on reservations:off')).toBeInTheDocument();
  });

  it('keeps everything on when the server answers an error', async () => {
    auth.value = { user: owner };
    stubFetch(answer(500, { message: 'boom' }));
    renderProbe();
    expect(await screen.findByText('tables:on stock:on reservations:on')).toBeInTheDocument();
  });

  it('keeps everything on when the server cannot be reached', async () => {
    auth.value = { user: owner };
    stubFetch(async () => { throw new TypeError('Failed to fetch'); });
    renderProbe();
    expect(await screen.findByText('tables:on stock:on reservations:on')).toBeInTheDocument();
  });

  it('keeps everything on for a broken answer', async () => {
    auth.value = { user: owner };
    stubFetch(answer(200, { capabilities: 'tables' }));
    renderProbe();
    expect(await screen.findByText('tables:on stock:on reservations:on')).toBeInTheDocument();
  });

  it('does not ask for the platform owner', () => {
    auth.value = { user: platform };
    const fetchMock = stubFetch(answer(200, { capabilities: [] }));
    renderProbe();
    expect(screen.getByText('tables:on stock:on reservations:on')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not ask when nobody is signed in', () => {
    const fetchMock = stubFetch(answer(200, { capabilities: [] }));
    renderProbe();
    expect(screen.getByText('tables:on stock:on reservations:on')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('without a provider everything is on', () => {
    render(<Probe />);
    expect(screen.getByText('tables:on stock:on reservations:on')).toBeInTheDocument();
  });
});

describe('capabilityFor (C8)', () => {
  it('maps the pages of a capability', () => {
    expect(capabilityFor('/admin/tables/qr')).toBe('qr-ordering');
    expect(capabilityFor('/admin/tables')).toBe('tables');
    expect(capabilityFor('/admin/feedback')).toBe('feedback');
    expect(capabilityFor('/reservations')).toBe('reservations');
    expect(capabilityFor('/expenses')).toBe('expenses');
    expect(capabilityFor('/kitchen')).toBe('kitchen-screen');
    expect(capabilityFor('/tokens')).toBe('tokens');
    expect(capabilityFor('/stock')).toBe('stock');
    expect(capabilityFor('/stock/report')).toBe('stock');
    expect(capabilityFor('/customers')).toBe('loyalty');
  });

  it('pages without a capability get none', () => {
    expect(capabilityFor('/pos')).toBeUndefined();
    expect(capabilityFor('/admin/menu')).toBeUndefined();
    expect(capabilityFor('/customersx')).toBeUndefined();
    expect(capabilityFor('/stockroom')).toBeUndefined();
    expect(capabilityFor('')).toBeUndefined();
    expect(capabilityFor(undefined)).toBeUndefined();
  });
});
