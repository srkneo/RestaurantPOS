// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { printDocument } from './directPrint';
import { setPrinter } from './printerSetting';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }) }),
  })),
}));

// PRN5ad: the test print through the app printer renders the receipt and calls the app once; a failure says why in the console.
const ADDRESS = '00:11:22:33:44:55';

function fakeApp(result = 'ok') {
  const app = { listPaired: vi.fn(() => JSON.stringify([{ name: 'E2E-58', address: ADDRESS }])), print: vi.fn(() => result) };
  window.AioPrinter = app;
  return app;
}

function stubFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 58, printLanguage: 'en' }) };
    if (url === '/api/about') return { ok: true, json: async () => ({ productName: 'AllInOne POS' }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const printLines = (spy) => spy.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith('[print]'));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete window.AioPrinter;
  localStorage.clear();
});

describe('PRN5ad printDocument through the app printer', () => {
  it('a test print with no width set sends bytes to the chosen app printer once and logs nothing', async () => {
    const app = fakeApp();
    stubFetch();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    setPrinter({ route: 'app', widthMm: null, appPrinter: ADDRESS });
    const showToast = vi.fn();
    const res = await printDocument({ kind: 'test', showToast, t: (k) => k });
    expect(res).toEqual({ ok: true, route: 'app' });
    expect(app.print).toHaveBeenCalledTimes(1);
    expect(app.print.mock.calls[0][0]).toBe(ADDRESS);
    expect(app.print.mock.calls[0][1].length).toBeGreaterThan(0);
    expect(showToast).not.toHaveBeenCalled();
    expect(printLines(errors)).toEqual([]);
  });

  it('negative: the app answering error logs route, code and reason and shows the short toast', async () => {
    fakeApp('error:Paper out');
    stubFetch();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    setPrinter({ route: 'app', appPrinter: ADDRESS });
    const showToast = vi.fn();
    const res = await printDocument({ kind: 'test', showToast, t: (k) => k });
    expect(res.ok).toBe(false);
    expect(printLines(errors)).toEqual(['[print] route=app code=appFailed Paper out']);
    expect(showToast).toHaveBeenCalledWith('Could not print. Check the printer is on and paired.', 'error', expect.objectContaining({ label: 'Use print window' }));
  });

  it('negative: print settings that cannot load are logged and the app is not called', async () => {
    const app = fakeApp();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    setPrinter({ route: 'app', appPrinter: ADDRESS });
    const res = await printDocument({ kind: 'test', showToast: vi.fn(), t: (k) => k });
    expect(res.ok).toBe(false);
    expect(printLines(errors)).toEqual(['[print] route=app code= HTTP 500']);
    expect(app.print).not.toHaveBeenCalled();
  });
});
