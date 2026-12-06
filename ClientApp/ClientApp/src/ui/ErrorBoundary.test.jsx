// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import ErrorBoundary from './ErrorBoundary';
import { resetErrorReporting } from '../errorReport';

function Bomb() {
  throw new Error('render boom');
}

describe('ErrorBoundary', () => {
  let fetchMock;
  let errorSpy;

  beforeEach(() => {
    resetErrorReporting();
    fetchMock = vi.fn(() => Promise.resolve({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    errorSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it('shows reload screen and reports once with source react and component stack', () => {
    render(
      <I18nProvider>
        <ErrorBoundary>
          <Bomb />
        </ErrorBoundary>
      </I18nProvider>
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong on this screen.');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.source).toBe('react');
    expect(body.message).toBe('render boom');
    expect(body.version).toBe('dev');
    expect(body.stack).toContain('Bomb');
  });

  it('renders healthy children normally without reporting', () => {
    render(
      <I18nProvider>
        <ErrorBoundary>
          <div>Healthy screen</div>
        </ErrorBoundary>
      </I18nProvider>
    );

    expect(screen.getByText('Healthy screen')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
