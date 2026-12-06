# ClientApp (`ClientApp/ClientApp/src`)

- **What it does**: React + Vite + Bootstrap 5 frontend: routes & role/capability guards (`AppRouter.jsx`, `AuthContext.jsx`, `CapabilityContext.jsx`), trilingual translations (`i18n/I18nContext.jsx` `en`/`gu`/`hi`), shared dialogs/forms/menus (`ui/`), offline POS cache/queue (`offline/`), print views (`print/`) and feature pages (`admin/`, `components/`, `about/`, `licence/`).
- **Main flow**: `CapabilityProvider` fetches `/api/me/capabilities` after login; `NavGroup` and `RequireCapability` hide/block switched-off features; screens call `fetch` / `send()` from `ui/forms.jsx` and report errors with `StateMessage` or `useToast()`.
- **Rules**:
  - Every UI label must use `t('key')` in `en`, `gu` and `hi`; never use `"restaurant"` in visible copy outside allowed keys (`businessWords.test.js`).
  - Dialogs use `pos-overlay` / `pos-dialog` + `DialogHeader` (`X` close button and `Esc`); only destructive actions are red.
  - Switched-off capabilities must hide menus, setup steps, Settings sections and report panels cleanly.
- **Test skeleton**:
```jsx
// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('My screen', () => {
  it('loads data cleanly', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, status: 200, json: async () => (url === '/api/auth/me' ? { email: 'a@b.c', roles: ['admin'] } : {}) })));
    render(<MemoryRouter><I18nProvider><AuthProvider><ToastProvider><div /></ToastProvider></AuthProvider></I18nProvider></MemoryRouter>);
    expect(await screen.findByText(/a/i, {}, { timeout: 5000 })).toBeInTheDocument();
  });
});
```
- **Common mistakes**:
  - First `findBy*` after fetch under parallel workers needs `{ timeout: 5000 }`.
  - Exact response mocks in older tests break if a component calls a second URL (always handle `/api/auth/me` and `/api/me/capabilities` when mounted inside providers).
  - Non-English strings edited by small LLMs can corrupt UTF-8; edit `gu`/`hi` via exact blocks.
