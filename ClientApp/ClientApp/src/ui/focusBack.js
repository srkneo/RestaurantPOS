// KEY3 (22 Dec 2026): when a window closes, the cursor goes back to the button that opened it (only when nothing else took it).
// Call it while the window opens; the answer is what to run when it closes.
export function focusBack(opener = document.activeElement) {
  return () => {
    setTimeout(() => {
      const now = document.activeElement;
      if (opener?.isConnected && opener !== document.body && (!now || now === document.body)) opener.focus();
    }, 0);
  };
}
