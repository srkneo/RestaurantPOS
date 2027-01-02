import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import '@fontsource/inter/500.css';
import '@fontsource/space-grotesk/500.css';
import { loadAndroidApp, loadWindowsApp } from '../about/about';
import FrontDownloads from './FrontDownloads';
import './FrontPage.css';

const WHATSAPP_HREF = 'https://wa.me/917984106327?text=Hi%2C%20I%20want%20a%20free%20demo%20of%20AllInOne%20POS';

const SLIDES = [
  { src: '/landing/slide-pos.jpg', title: 'Billing in a few taps', caption: 'Tap or search items, the cart totals itself.' },
  { src: '/landing/slide-weight.jpg', title: 'Sell by kg or litre', caption: '250 g, 500 g, 1 kg - or type any amount.' },
  { src: '/landing/slide-bill.jpg', title: 'Pay in one tap', caption: 'Cash or UPI. Note buttons show the change.' },
  { src: '/landing/slide-kitchen.jpg', title: 'Kitchen screen', caption: 'Orders reach the kitchen live.' },
  { src: '/landing/slide-tokens.jpg', title: 'Token display', caption: 'Customers see when their order is ready.' },
  { src: '/landing/slide-report.jpg', title: 'Z report in one tap', caption: 'Print it or share it on WhatsApp.' },
  // FRONT2 (24 Dec 2026): the grocery counter has its own screens in the same slideshow.
  { grocery: true, src: '/landing/grocery-counter.jpg', title: 'Scan and bill', caption: 'Every scan adds the item. The whole counter works from the keyboard.' },
  { grocery: true, src: '/landing/grocery-find.jpg', title: 'Find goods as you type', caption: 'A name, a short code or a barcode, with price and stock.' },
  { grocery: true, src: '/landing/grocery-paid.jpg', title: 'Paid, printed, sent', caption: 'Print the bill or send its link on WhatsApp.' },
  { grocery: true, src: '/landing/grocery-stock.jpg', title: 'Stock that counts itself', caption: 'Every sale, purchase and return moves the stock.' },
  { grocery: true, src: '/landing/grocery-khata.jpg', title: 'Khata for regular customers', caption: 'Who owes what, with a limit you set for each customer.' },
];
const GROCERY_FIRST = SLIDES.findIndex((s) => s.grocery);

const TYPES = [
  'Restaurant', 'Cafe', 'Takeaway counter', 'Cloud kitchen', 'Bakery', 'Dairy',
  'Sweet and farsan shop', 'Ice-cream parlour', 'Juice bar', 'Tea and coffee stall',
  'Pan shop', 'Food truck', 'Fruit and vegetable shop',
  'Grocery store', 'Supermarket',
];

const FEATURES = [
  { title: 'Billing in seconds', text: 'Dine-in, takeaway or quick counter bills. Split payments, discounts with limits, and note buttons that show the change.', icon: 'M3 7h18v13H3zM3 7l2-4h14l2 4M8 12h8M8 16h5' },
  { title: 'Kitchen screen and KOT', text: 'Orders reach the kitchen live by station. Start cooking, mark ready, or print a KOT.', icon: 'M4 21h16M6 17h12M8 3v6a4 4 0 0 0 8 0V3M12 13v4' },
  { title: 'Token numbers', text: 'Every takeaway order gets a token, and the token screen shows customers when food is ready.', icon: 'M4 5h16v14H4zM8 9h3v6H8zM13 9h3v6h-3z' },
  { title: 'Sell by kg or litre', text: 'The How much? window takes 250 g, 500 g, 1 kg or any amount, and stock goes down by exactly that.', icon: 'M12 3v4M5 7h14l-2 12H7zM9 11v4M15 11v4' },
  { title: 'Live stock and recipes', text: 'Low-stock warnings, stock counts, recipes that use up stock, and items sold straight from stock.', icon: 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10' },
  { title: 'GST bills and Tally', text: 'GST invoices on 58 or 80 mm printers, GST bills as CSV, and a Tally XML file for your accountant.', icon: 'M7 3h10v18l-3-2-2 2-2-2-3 2zM9 8h6M9 12h6' },
  { title: 'WhatsApp bill and UPI', text: 'Send the bill to the customer on WhatsApp with a link to the printed bill. UPI QR for quick payment.', icon: 'M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.4A8.4 8.4 0 1 1 21 11.5z' },
  { title: 'Day close and Z report', text: 'Cash count with every cash in and out, expenses, and the Z report to print or share.', icon: 'M4 4h16v16H4zM8 9h8M8 13h8M8 17h4' },
  { title: 'Keeps billing offline', text: 'The Shop PC edition bills without internet, backs up every night and copies the backup off the PC.', icon: 'M2 8a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01' },
];

// FRONT2: what a grocery store or supermarket gets, next to a screen of its counter.
const GROCERY = [
  { title: 'Barcode billing', text: 'Plug in any USB or Bluetooth scanner and start. The same item again only adds one more.' },
  { title: 'Loose goods by weight', text: 'Sell rice, dal and vegetables by the kg or gram, each with its short code.' },
  { title: 'MRP, offers and price rules', text: 'The bill shows what the customer saved. Cashiers can give only the discounts you allow.' },
  { title: 'Purchases, batch and expiry', text: 'Enter the supplier\'s bill once: stock, cost price and expiry dates are up to date.' },
  { title: 'Khata', text: 'Sell on credit to regular customers, with a limit, a statement and part payments.' },
  { title: 'Barcode labels and stock take', text: 'Print labels for goods without a barcode, and count the shelves with the scanner.' },
];

// SELF1: no visit is needed for either way.
const WAYS = [
  { title: 'On the web', main: true, to: '/signup', button: 'Start on the web', points: ['Nothing to install: phone, tablet, laptop or PC', 'See your sales from home', 'Your bills are safe in the cloud', 'Pay by the month or the year'] },
  { title: 'On your own PC', to: '/download', button: 'Download for Windows', points: ['Works fully without internet', 'Your bills stay on your PC', 'Next, Next, Finish: you install it yourself', 'Pay by the year, by UPI inside the software'] },
];

const EXTRAS = ['Table QR ordering', 'Reservations', 'Loyalty points', 'Staff roles and PIN', 'Activity log', 'Bills can\'t be deleted', 'Sales reports'];

const STEPS = [
  { n: '1', title: 'Tell us your business type', text: 'Restaurant, bakery, dairy, grocery and more: the right features and a sample menu or goods list are ready.' },
  { n: '2', title: 'Add your menu and staff', text: 'Keep the sample items, add your own or bring them from Excel, with prices, GST and kg or litre items.' },
  { n: '3', title: 'Start billing on any device', text: 'Phone, tablet, laptop or shop PC. Print on your thermal printer or send the bill on WhatsApp.' },
];

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export default function FrontPage() {
  const [index, setIndex] = useState(0);
  const [hovering, setHovering] = useState(false);
  const [hidden, setHidden] = useState(() => (typeof document !== 'undefined' && document.visibilityState === 'hidden'));
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const [apps, setApps] = useState({});

  // INSTMAIN1: what can be downloaded from this server.
  useEffect(() => {
    let alive = true;
    loadWindowsApp().then((windows) => { if (alive && windows) setApps((a) => ({ ...a, windows })); });
    loadAndroidApp().then((android) => { if (alive && android) setApps((a) => ({ ...a, android })); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisibility = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  useEffect(() => {
    if (hovering || hidden || reducedMotion) return undefined;
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % SLIDES.length);
    }, 4000);
    return () => clearInterval(timer);
  }, [hovering, hidden, reducedMotion]);

  const go = (step) => setIndex((i) => (i + step + SLIDES.length) % SLIDES.length);
  const current = SLIDES[index];
  const grocery = current.grocery === true;

  return (
    <div className="front-page">
      <header className="front-header">
        <div className="front-container front-header-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: '#0d6e50', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="12" rx="2" />
                <path d="M7 8h10M7 12h6M12 16v4M8 20h8" />
              </svg>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.1 }}>
              <span style={{ font: "700 19px 'Space Grotesk', sans-serif" }}>AllInOne POS</span>
              <span style={{ fontSize: 12, color: '#4b5d54' }}>by Vyom Solutions</span>
            </div>
          </div>

          <nav aria-label="Page" className="front-nav">
            <a href="#features" className="front-nav-link">Features</a>
            <a href="#types" className="front-nav-link">Businesses</a>
            <a href="#grocery" className="front-nav-link">Grocery</a>
            <Link to="/pricing" className="front-nav-link">Pricing</Link>
            <Link to="/download" className="front-nav-link">Download</Link>
            <Link className="front-btn front-btn-login" to="/login">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                <path d="M10 17l5-5-5-5" />
                <path d="M15 12H3" />
              </svg>
              Login
            </Link>
            <Link className="front-btn front-btn-trial" to="/signup">Start free trial</Link>
          </nav>
        </div>
      </header>

      <section className="front-hero">
        <div className="front-container front-hero-inner">
          <div className="front-hero-copy">
            <span style={{ alignSelf: 'flex-start', padding: '6px 12px', borderRadius: 999, background: 'rgba(255,255,255,0.12)', fontSize: 14, fontWeight: 600, color: '#bdeed8' }}>
              Cloud + offline billing for Indian businesses
            </span>
            <h1 className="front-h1">One POS for every counter.</h1>
            <p style={{ margin: 0, fontSize: 19, lineHeight: 1.55, color: '#d4efe3' }}>
              Billing, kitchen, tokens, stock and GST for restaurants, cafes, bakeries, dairies, sweet shops, takeaways, grocery stores and supermarkets. On your phone, tablet, laptop or a shop PC that keeps billing without internet.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              <Link className="front-btn front-btn-trial front-btn-hero-trial" to="/signup">Start 30-day free trial</Link>
              {/* SELF1 (owner, 25 Dec 2026): the visitor chooses: on the web, or installed on the own PC. */}
              <Link className="front-btn front-btn-hero-wa" to="/download">Install on your PC</Link>
              <a className="front-btn front-btn-hero-wa" href={WHATSAPP_HREF} target="_blank" rel="noopener noreferrer">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.4A8.4 8.4 0 1 1 21 11.5z" />
                </svg>
                Free demo on WhatsApp
              </a>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, fontSize: 14, color: '#bdeed8' }}>
              <span>✓ No card needed</span>
              <span>✓ English · ગુજરાતી · हिन्दी</span>
              <span>✓ 58 / 80 mm printers</span>
            </div>
          </div>

          <div
            className="front-hero-slide"
            aria-label="Product screen previews"
            onMouseEnter={() => setHovering(true)}
            onMouseLeave={() => setHovering(false)}
          >
            <div className="front-kinds" role="group" aria-label="Screens for">
              <button type="button" aria-pressed={!grocery} className="front-kind" onClick={() => setIndex(0)}>Restaurants and food</button>
              <button type="button" aria-pressed={grocery} className="front-kind" onClick={() => setIndex(GROCERY_FIRST)}>Grocery and supermarket</button>
            </div>
            <div style={{ background: '#ffffff', borderRadius: 20, padding: 10, boxShadow: '0 30px 60px rgba(0,0,0,0.28)' }}>
              <div style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', aspectRatio: '16 / 9', background: '#e9f0ec' }}>
                <img
                  src={current.src}
                  alt={current.title}
                  loading={index === 0 ? undefined : 'lazy'}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top left', display: 'block' }}
                />
                <button
                  type="button"
                  onClick={() => go(-1)}
                  aria-label="Previous screen"
                  style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', width: 44, height: 44, borderRadius: 22, border: 0, background: 'rgba(18,32,26,0.72)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M15 18l-6-6 6-6" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => go(1)}
                  aria-label="Next screen"
                  style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', width: 44, height: 44, borderRadius: 22, border: 0, background: 'rgba(18,32,26,0.72)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 18l6-6-6-6" />
                  </svg>
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ font: "600 20px 'Space Grotesk', sans-serif" }}>{current.title}</span>
                <span style={{ fontSize: 15, color: '#bdeed8' }}>{current.caption}</span>
              </div>
              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                {SLIDES.map((s, k) => ((s.grocery === true) === grocery) && (
                  <button
                    key={s.title}
                    type="button"
                    className="front-dot-btn"
                    onClick={() => setIndex(k)}
                    aria-label={`Show ${s.title}`}
                    aria-pressed={k === index}
                  >
                    <span
                      className="front-dot"
                      style={k === index ? { background: '#f2b01e', width: 26 } : { background: 'rgba(255,255,255,0.45)', width: 10 }}
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <FrontDownloads windows={apps.windows} android={apps.android} />

      <section id="types" className="front-container front-types">
        <h2 style={{ margin: 0, font: "700 32px 'Space Grotesk', sans-serif" }}>Made for your kind of business</h2>
        <p style={{ margin: 0, fontSize: 17, color: '#4b5d54' }}>
          Pick your business type: the right features and a sample menu are ready on day one. Features you don't need stay hidden.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {TYPES.map((name) => (
            <span key={name} style={{ padding: '10px 16px', borderRadius: 999, background: '#ffffff', border: '1px solid #d5e4dc', fontWeight: 500, fontSize: 15 }}>
              {name}
            </span>
          ))}
        </div>
      </section>

      <section id="grocery" className="front-grocery" aria-labelledby="front-grocery-title">
        <div className="front-container front-grocery-inner">
          <div className="front-grocery-copy">
            <h2 id="front-grocery-title" style={{ margin: 0, font: "700 32px 'Space Grotesk', sans-serif" }}>For grocery stores and supermarkets</h2>
            <p style={{ margin: 0, fontSize: 17, color: '#4b5d54' }}>
              A counter made for shops: no tables, no kitchen, only what a grocery needs.
            </p>
            <ul className="front-grocery-list">
              {GROCERY.map((g) => (
                <li key={g.title}>
                  <h3 style={{ margin: 0, font: "600 17px 'Space Grotesk', sans-serif" }}>{g.title}</h3>
                  <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: '#4b5d54' }}>{g.text}</p>
                </li>
              ))}
            </ul>
            <Link className="front-btn front-btn-login" style={{ alignSelf: 'flex-start' }} to="/signup">Try it for your shop</Link>
          </div>
          <img className="front-grocery-shot" src="/landing/grocery-counter.jpg" alt="Grocery counter of AllInOne POS" loading="lazy" width="1280" height="720" />
        </div>
      </section>

      <section id="ways" className="front-container front-features" aria-labelledby="front-ways">
        <h2 id="front-ways" style={{ margin: 0, font: "700 32px 'Space Grotesk', sans-serif" }}>Two ways to use it. Both free for 30 days.</h2>
        <div className="front-ways">
          {WAYS.map((w) => (
            <div key={w.title} className="front-card">
              <h3 style={{ margin: 0, font: "600 21px 'Space Grotesk', sans-serif" }}>{w.title}</h3>
              <ul style={{ margin: 0, paddingLeft: 20, fontSize: 15, lineHeight: 1.7, color: '#4b5d54' }}>
                {w.points.map((x) => <li key={x}>{x}</li>)}
              </ul>
              <Link className={`front-btn ${w.main ? 'front-btn-login' : 'front-btn-trial'}`} style={{ alignSelf: 'flex-start', marginTop: 'auto' }} to={w.to}>{w.button}</Link>
            </div>
          ))}
        </div>
      </section>

      <section id="features" className="front-container front-features">
        <h2 style={{ margin: 0, font: "700 32px 'Space Grotesk', sans-serif" }}>Everything the counter needs</h2>
        <div className="front-grid">
          {FEATURES.map((f) => (
            <div key={f.title} className="front-card">
              <div style={{ width: 44, height: 44, borderRadius: 12, background: '#e3f4ec', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0d6e50" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={f.icon} />
                </svg>
              </div>
              <h3 style={{ margin: 0, font: "600 19px 'Space Grotesk', sans-serif" }}>{f.title}</h3>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: '#4b5d54' }}>{f.text}</p>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <span style={{ fontWeight: 600, color: '#2b3b33' }}>Also included:</span>
          {EXTRAS.map((x) => (
            <span key={x} style={{ padding: '8px 14px', borderRadius: 10, background: '#e9f0ec', fontSize: 14, fontWeight: 500 }}>
              {x}
            </span>
          ))}
        </div>
      </section>

      <section style={{ background: '#ffffff', borderTop: '1px solid #e3ebe6', borderBottom: '1px solid #e3ebe6' }}>
        <div className="front-container front-steps-inner">
          <div style={{ flex: '1 1 460px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 22 }}>
            <h2 style={{ margin: 0, font: "700 32px 'Space Grotesk', sans-serif" }}>Start billing in three steps</h2>
            {STEPS.map((s) => (
              <div key={s.n} style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                <span style={{ flex: '0 0 auto', width: 40, height: 40, borderRadius: 20, background: '#0d6e50', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', font: "700 17px 'Space Grotesk', sans-serif" }}>
                  {s.n}
                </span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ font: "600 18px 'Space Grotesk', sans-serif" }}>{s.title}</span>
                  <span style={{ fontSize: 15, lineHeight: 1.55, color: '#4b5d54' }}>{s.text}</span>
                </div>
              </div>
            ))}
          </div>
          <div style={{ flex: '0 1 300px', margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 260, maxWidth: '100%', borderRadius: 36, background: '#12201a', padding: 12, boxShadow: '0 24px 48px rgba(10,77,58,0.25)' }}>
              <img src="/landing/phone-pos.jpg" alt="AllInOne POS on a phone" loading="lazy" style={{ width: '100%', borderRadius: 26, display: 'block' }} />
            </div>
            <span style={{ fontSize: 14, color: '#4b5d54' }}>The same app on any phone</span>
          </div>
        </div>
      </section>

      <section className="front-container front-band-wrap">
        <div className="front-band">
          <div style={{ flex: '1 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, font: "700 34px 'Space Grotesk', sans-serif", color: '#ffffff' }}>Try it free for 30 days</h2>
            <p style={{ margin: 0, fontSize: 17, color: '#d4efe3' }}>
              See it with your own menu. Call or WhatsApp us for a free demo: we set it up with you.
            </p>
            <p style={{ margin: 0, fontSize: 17, fontWeight: 600, overflowWrap: 'anywhere' }}>+91 79841 06327 · vyomsolutions.pos@gmail.com</p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <Link className="front-btn front-btn-trial front-btn-hero-trial" to="/signup">Start free trial</Link>
            <a className="front-btn front-btn-band-wa" href={WHATSAPP_HREF} target="_blank" rel="noopener noreferrer">WhatsApp us</a>
          </div>
        </div>
      </section>

      <footer className="front-footer">
        <div className="front-container" style={{ paddingTop: 22, paddingBottom: 22, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', justifyContent: 'space-between', fontSize: 14, color: '#4b5d54' }}>
          <span>© 2026 Vyom Solutions · AllInOne POS</span>
          <div className="front-footer-links">
            <Link to="/login">Login</Link>
            <Link to="/pricing">Pricing</Link>
            <Link to="/download">Download</Link>
            <Link to="/terms">Terms</Link>
            <Link to="/privacy">Privacy</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
