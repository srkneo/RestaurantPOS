import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n/I18nContext';
import Icon from '../ui/Icon';
import CameraScan from './CameraScan';
import { canUseCamera } from './cameraReader';
import { QUIET, judgeScan } from './scannerCheck';

// SCAN1 (24 Dec 2026): a barcode scanner needs no setup in the app: it types the number and presses Enter. This page says how
// to connect one and, after a scan, that it works or what to change on it.
const WAYS = ['usb', 'dongle', 'bluetooth'];
const NOTHING = ['cable', 'charge', 'notepad'];
const WORKS = ['good', 'boxOnly', 'camera'];

export default function RetailScannerPage() {
  const t = useT();
  const boxRef = useRef(null);
  const keysRef = useRef([]);
  const quietRef = useRef(null);
  const askRef = useRef(0);
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [product, setProduct] = useState(null);
  const [good, setGood] = useState(0);

  useEffect(() => {
    boxRef.current?.focus();
    return () => clearTimeout(quietRef.current);
  }, []);

  const findProduct = async (code) => {
    askRef.current += 1;
    const ask = askRef.current;
    const res = await fetch(`/api/retail/products/code/${encodeURIComponent(code)}`).catch(() => null);
    if (ask !== askRef.current) return;
    if (res?.ok) setProduct({ name: (await res.json().catch(() => null))?.name ?? '' });
    else if (res?.status === 404) setProduct({ name: null });
  };

  const finish = (end) => {
    clearTimeout(quietRef.current);
    const found = judgeScan(keysRef.current, end);
    keysRef.current = [];
    if (!found) return;
    // A code without Enter: slow typing is left alone until the person presses Enter.
    if (end === null && found.kind === 'typed') return;
    setText('');
    show(found);
  };

  const show = (found) => {
    setProduct(null);
    setResult(found);
    if (WORKS.includes(found.kind)) {
      setGood((n) => n + 1);
      findProduct(found.code);
    }
  };

  const onKeyDown = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Enter' || (e.key === 'Tab' && keysRef.current.length > 3)) {
      e.preventDefault();
      finish(e.key);
      return;
    }
    if (e.key.length !== 1) return;
    keysRef.current.push({ key: e.key, time: e.timeStamp });
    clearTimeout(quietRef.current);
    quietRef.current = setTimeout(() => finish(null), QUIET);
  };

  const works = result && WORKS.includes(result.kind);
  return (
    <main className="pos-page">
      <div className="pos-page-head">
        <h1>{t('nav.retailScanner')}</h1>
      </div>
      <p className="pos-hint">{t('retail.scanner.intro')}</p>

      <section className="pos-card p-3 mb-3" aria-labelledby="scanner-test-title">
        <h2 id="scanner-test-title" className="h5">{t('retail.scanner.test')}</h2>
        <label htmlFor="scanner-test-box" className="form-label">{t('retail.scanner.box')}</label>
        <input id="scanner-test-box" ref={boxRef} className="form-control form-control-lg" autoComplete="off" value={text}
          onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} />
        <div role="status" data-testid="scanner-result">
          {result && (
            <div className={`alert mt-3 mb-0 ${works ? 'alert-success' : 'alert-warning'}`}>
              <strong><Icon name={works ? 'circle-check' : 'triangle-exclamation'} className="me-1" />{t(`retail.scanner.${result.kind}.title`)}</strong>
              <div>{t(`retail.scanner.${result.kind}.text`)}</div>
              <div className="mt-1">{t('retail.scanner.read', { code: result.code })}</div>
              {product && <div>{product.name === null ? t('retail.scanner.unknown') : t('retail.scanner.product', { name: product.name })}</div>}
              {works && good > 1 && <div>{t('retail.scanner.count', { count: good })}</div>}
            </div>
          )}
        </div>
        {works && <Link to="/retail/billing" className="btn btn-primary mt-3">{t('retail.scanner.toCounter')}</Link>}
      </section>

      <section className="pos-card p-3 mb-3" aria-labelledby="scanner-ways-title">
        <h2 id="scanner-ways-title" className="h5">{t('retail.scanner.connect')}</h2>
        <ul className="mb-0">
          {WAYS.map((way) => <li key={way}><strong>{t(`retail.scanner.${way}.title`)}</strong> {t(`retail.scanner.${way}.text`)}</li>)}
        </ul>
      </section>

      <section className="pos-card p-3 mb-3" aria-labelledby="scanner-camera-title">
        <h2 id="scanner-camera-title" className="h5">{t('retail.camera.section')}</h2>
        <p>{t('retail.camera.sectionText')}</p>
        {canUseCamera() ? <CameraScan always once words onScan={(code) => show({ kind: 'camera', code })} />
          : <p className="pos-hint mb-0">{t('retail.camera.needsHttps')}</p>}
      </section>

      <section className="pos-card p-3" aria-labelledby="scanner-nothing-title">
        <h2 id="scanner-nothing-title" className="h5">{t('retail.scanner.nothing')}</h2>
        <ol className="mb-0">
          {NOTHING.map((step) => <li key={step}>{t(`retail.scanner.nothing.${step}`)}</li>)}
        </ol>
      </section>
    </main>
  );
}
