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
