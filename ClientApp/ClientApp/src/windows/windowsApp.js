// WIN1a (22 Dec 2026): what the web app knows about the AllInOne POS app for Windows. The app puts window.allInOnePos on the
// pages of its own POS server; in a browser it is not there. Only this file reads it (windowsApp.test.jsx checks that), so no
// screen, price or rule behaves differently on Windows: a fix and a test on the web count for the Windows app too.
export function windowsApp(win = typeof window === 'undefined' ? undefined : window) {
  const app = win?.allInOnePos;
  return app && app.platform === 'windows' ? app : null;
}

// The two editions of the app: 'grocery' or 'restaurant'; null in a browser or for an edition we don't know.
export function windowsEdition(app = windowsApp()) {
  return app?.edition === 'grocery' || app?.edition === 'restaurant' ? app.edition : null;
}

// True when the app on this PC is made for the other kind of business. It still works; the note only offers the right one.
export function isOtherEdition(edition, groceryOnly) {
  return edition === 'grocery' ? !groceryOnly : edition === 'restaurant' && groceryOnly;
}

export const ASK_TIMEOUT_MS = 30000;
let lastId = 0;

// WIN1b: asks the app for something only Windows can do: the list of printers, or printing without a window. The app answers
// { id, ok, ... } or { id, ok: false, code, message }; a wrong or missing answer is an error with a code.
export function askWindows(type, data = {}, { timeoutMs = ASK_TIMEOUT_MS } = {}) {
  const app = typeof window === 'undefined' ? null : window.chrome?.webview;
  if (!windowsApp() || typeof app?.postMessage !== 'function') return Promise.reject(windowsError('windowsFailed', 'Not in the Windows app'));
  lastId += 1;
  const id = `pos-${lastId}`;
  return new Promise((resolve, reject) => {
    let timer = null;
    const listen = (event) => {
      if (event.data?.id !== id) return;
      stop();
      if (event.data.ok === true) resolve(event.data);
      else reject(windowsError(event.data.code || 'windowsFailed', event.data.message));
    };
    const stop = () => {
      clearTimeout(timer);
      app.removeEventListener('message', listen);
    };
    timer = setTimeout(() => {
      stop();
      reject(windowsError('windowsFailed', 'The Windows app did not answer'));
    }, timeoutMs);
    app.addEventListener('message', listen);
    app.postMessage(JSON.stringify({ ...data, type, id }));
  });
}

function windowsError(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}
