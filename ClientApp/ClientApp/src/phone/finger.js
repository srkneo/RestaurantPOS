// FINGER1: this phone has a fingerprint or face saved, and Android lets the app ask for it (FingerOpen.kt).
export const fingerReady = () => window.AioPhone?.fingerReady?.() === true;
