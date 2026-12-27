import React from 'react';
import { versionText } from '../about/about';

const KINDS = { restaurant: 'Restaurant or cafe', grocery: 'Grocery store' };
const TITLE = "600 19px 'Space Grotesk', sans-serif";
const size = (bytes) => `${Math.max(1, Math.round(bytes / 1048576))} MB`;
const SHOP_PC_START = 'Free for 30 days: it starts with your mobile number, no licence key.';

// INSTMAIN1 (owner, 26 Dec 2026: "all installers should show on the main page"): every app of this server with its download.
// windows and android come from GET /api/app/windows and /api/app/android; a card without a file on the server is not shown.
export default function FrontDownloads({ windows, android }) {
  const cards = [
    { key: 'shop', title: 'Windows PC, works without internet', text: `The software and all bills stay on your own PC. ${SHOP_PC_START}`, guide: '17-windows-shop-pc', files: windows?.installers.filter((i) => i.shop) },
    { key: 'web', title: 'Windows PC, with internet', text: 'For your account on this website: prints without a print window and opens with the PC.', guide: '16-windows-app', files: windows?.installers.filter((i) => !i.shop) },
  ].filter((c) => c.files?.length > 0);
  if (cards.length === 0 && !android) return null;

  return (
    <section id="downloads" className="front-container front-types" aria-labelledby="front-downloads">
      <h2 id="front-downloads" style={{ margin: 0, font: "700 32px 'Space Grotesk', sans-serif" }}>Download the app</h2>
      <p style={{ margin: 0, fontSize: 17, color: '#4b5d54' }}>Or use it in the browser: nothing to install.</p>
      <div className="front-grid front-downloads">
        {cards.map((c) => (
          <div key={c.key} className="front-card" data-testid={`front-download-${c.key}`}>
            <h3 style={{ margin: 0, font: TITLE }}>{c.title}</h3>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: '#4b5d54' }}>{c.text}</p>
            <div className="front-files">
              {c.files.map((i) => <a key={i.edition} className="front-btn front-btn-login" href={i.url} download>{KINDS[i.edition]} ({size(i.size)})</a>)}
            </div>
            <span style={{ fontSize: 14, color: '#4b5d54' }}>Windows 10 or 11 · {versionText(windows.version)} · <a href={`/api/public/guide/${c.guide}`}>How to install it</a></span>
          </div>
        ))}
        {android && (
          <div className="front-card" data-testid="front-download-android">
            <h3 style={{ margin: 0, font: TITLE }}>Android phone, tablet or TV</h3>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: '#4b5d54' }}>Take orders, print on a Bluetooth printer, or make a TV the kitchen screen. Open the file and allow the installation.</p>
            <div className="front-files">
              <a className="front-btn front-btn-login" href={android.url} download>Android app</a>
            </div>
            <span style={{ fontSize: 14, color: '#4b5d54' }}>{versionText(android.version)} · On a TV, type in its browser: <strong style={{ overflowWrap: 'anywhere' }}>{window.location.host}{android.url}</strong></span>
          </div>
        )}
      </div>
    </section>
  );
}
