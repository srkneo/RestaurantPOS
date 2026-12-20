// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider, useT } from './i18n/I18nContext';
import { CapabilityProvider, ROUTE_CAPABILITIES, capabilityFor, useCapabilities } from './CapabilityContext';
import RequireCapability from './components/RequireCapability';
import NavGroup from './ui/NavGroup';
import { adminMenuItems } from './ui/adminMenu';

const auth = vi.hoisted(() => ({ value: { user: null } }));
vi.mock('./AuthContext', () => ({ useAuth: () => auth.value }));

const owner = { email: 'owner@pos.local', roles: ['admin'] };
const ALL_KEYS = Array.from(new Set(ROUTE_CAPABILITIES.map(([, k]) => k)));

function stubFetch(impl) {
  const fn = vi.fn(impl);
  vi.stubGlobal('fetch', fn);
  return fn;
}

const answer = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

function CapsReady() { const { loading } = useCapabilities(); return loading ? null : <span data-testid="caps-ready" />; }

function NavMatrix({ licenceRequired = true }) {
  const t = useT();
  const roles = owner.roles;
  const adminItems = adminMenuItems(roles, t, licenceRequired);
  return (
    <nav aria-label="Main">
      <NavGroup label={t('nav.group.orders')} items={[
        { to: '/orders', label: t('nav.orders') },
        { to: '/reservations', label: t('nav.reservations') },
        { to: '/customers', label: t('nav.customers') },
        { to: '/day-close', label: t('nav.dayClose') },
        { to: '/expenses', label: t('nav.expenses') },
      ]} />
      <NavGroup label={t('nav.group.kitchen')} items={[
        { to: '/kitchen', label: t('nav.kitchen') },
        { to: '/tokens', label: t('nav.tokens') },
      ]} />
      <NavGroup label={t('nav.group.menu')} items={[
        { to: '/admin/menu', label: t('nav.menu') },
        { to: '/stock', label: t('nav.stock') },
        { to: '/admin/tables', label: t('nav.tables') },
      ]} />
      <NavGroup label={t('nav.group.reports')} items={[
        { to: '/reports/day', label: t('nav.dayReport') },
        { to: '/admin/reports', label: t('nav.reports') },
        { to: '/admin/feedback', label: t('nav.feedback') },
      ]} />
      <NavGroup label={t('nav.group.admin')} items={adminItems} />
      <CapsReady />
    </nav>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: null };
});

describe('Capability matrix (QA2a)', () => {
  it.each(ROUTE_CAPABILITIES)('capabilityFor(%s) and subpaths give %s', (path, key) => {
    expect(capabilityFor(path)).toBe(key);
    expect(capabilityFor(`${path}/x`)).toBe(key);
  });

  it.each(ALL_KEYS)('RequireCapability blocks %s when missing and shows child when present', async (key) => {
    auth.value = { user: owner };
    stubFetch(answer(200, { capabilities: ALL_KEYS.filter((k) => k !== key) }));
    render(
      <I18nProvider initialLang="en">
        <CapabilityProvider>
          <RequireCapability capability={key}><div>Allowed content {key}</div></RequireCapability>
        </CapabilityProvider>
      </I18nProvider>,
    );
    // FIX01: grocery billing has its own message; every other capability has the general one.
    const off = key === 'retail' ? 'Grocery billing is not switched on for this shop.' : 'This feature is not in your plan. Ask your provider to switch it on.';
    expect(await screen.findByText(off, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText(`Allowed content ${key}`)).not.toBeInTheDocument();

    cleanup();
    stubFetch(answer(200, { capabilities: [key] }));
    render(
      <I18nProvider initialLang="en">
        <CapabilityProvider>
          <RequireCapability capability={key}><div>Allowed content {key}</div></RequireCapability>
        </CapabilityProvider>
      </I18nProvider>,
    );
    expect(await screen.findByText(`Allowed content ${key}`, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it.each(ALL_KEYS)('main nav and admin menu hide every entry mapped to missing capability %s', async (missingKey) => {
    auth.value = { user: owner };
    const fetchMock = stubFetch(answer(200, { capabilities: ALL_KEYS.filter((k) => k !== missingKey) }));
    const { container } = render(
      <MemoryRouter>
        <I18nProvider initialLang="en">
          <CapabilityProvider>
            <NavMatrix />
          </CapabilityProvider>
        </I18nProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('caps-ready', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    for (const btn of screen.queryAllByRole('button')) {
      fireEvent.click(btn);
    }

    const links = Array.from(container.querySelectorAll('a'));
    const hrefs = links.map((a) => a.getAttribute('href'));
    const mappedToMissing = hrefs.filter((href) => capabilityFor(href) === missingKey);
    expect(mappedToMissing).toEqual([]);
  });
});
