// KDS3: the AllInOne POS Android app tells the page whether it runs on an Android TV / TV stick (window.AioApp.isTv()).
// Anything else (phones, tablets, browsers, an app without this method) counts as not a TV.
export function isTvApp() {
  try {
    return typeof window !== 'undefined' && typeof window.AioApp?.isTv === 'function' && window.AioApp.isTv() === true;
  } catch {
    return false;
  }
}
