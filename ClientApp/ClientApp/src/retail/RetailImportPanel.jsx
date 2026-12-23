import React, { useRef, useState } from 'react';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { uploadProblem } from './retailStarter';
import './retail.css';

const URL = '/api/retail/products/import';

// IMP1 (Mahesh, 22 Dec 2026): the shop's own product list from Excel or CSV, on Grocery products. Choosing a file only checks it;
// the owner sees how many products are new and presses Add. Wrong rows are listed and nothing is added.
export default function RetailImportPanel({ onChanged }) {
  const t = useT();
  const { showToast } = useToast();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [check, setCheck] = useState(null);
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);

  const post = async (chosen, save) => {
    setBusy(true);
    setProblem(null);
    try {
      const body = new FormData();
      body.append('file', chosen);
      const res = await fetch(`${URL}?save=${save}`, { method: 'POST', body });
      const data = await res.json().catch(() => null);
      if (!res.ok || typeof data?.new !== 'number') {
        setProblem(uploadProblem(data, t('common.error')));
        setCheck(null);
        return null;
      }
      return data;
    } catch {
      setProblem({ message: t('pos.networkError'), rows: [], more: 0 });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const choose = async (e) => {
    const chosen = e.target.files && e.target.files[0];
    // Empty again, so the same file can be chosen after it is corrected.
    e.target.value = '';
    if (!chosen) return;
    setFile(chosen);
    setCheck(null);
    setCheck(await post(chosen, false));
  };

  const add = async () => {
    const done = await post(file, true);
    if (!done) return;
    showToast(t('retail.import.added', { count: done.new }));
    setCheck(null);
    setFile(null);
    if (onChanged) onChanged();
  };

  const cancel = () => {
    setCheck(null);
    setFile(null);
    input.current?.focus();
  };

  return (
    <details className="pos-card mb-3 p-3" data-testid="retail-import">
      <summary className="fw-semibold">{t('retail.import.title')}</summary>
      <p className="pos-hint mt-2">{t('retail.import.intro')}</p>
      <div className="d-flex flex-wrap gap-2 align-items-center">
        <a className="btn btn-outline-secondary btn-sm px-3" href={`${URL}/sample.csv`} download>{t('retail.import.sample')}</a>
        <label htmlFor="retail-import-file" className="btn btn-outline-primary btn-sm px-3 mb-0">{t('retail.import.choose')}</label>
        <input id="retail-import-file" ref={input} type="file" className="visually-hidden" disabled={busy} onChange={choose}
          accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
        {busy && <span className="pos-hint" role="status">{t('retail.import.reading')}</span>}
      </div>

      {problem && (
        <div className="alert alert-danger py-2 mt-2 mb-0" role="alert">
          <div>{problem.message}</div>
          {problem.rows.length > 0 && <ul className="mb-0">{problem.rows.map((row) => <li key={row}>{row}</li>)}</ul>}
          {problem.more > 0 && <div>{t('retail.priceSheet.more', { count: problem.more })}</div>}
        </div>
      )}

      {check && (
        <section className="mt-3" aria-labelledby="retail-import-check" data-testid="retail-import-check">
          <h2 id="retail-import-check" className="fs-6 fw-semibold">{t('retail.import.found', { name: file?.name ?? '', count: check.new })}</h2>
          <ul className="mb-2">
            {check.skipped > 0 && <li>{t('retail.import.skipped', { count: check.skipped })}</li>}
            {check.withStock > 0 && <li>{t('retail.import.withStock', { count: check.withStock })}</li>}
            <li>{t('retail.import.columns', { list: check.columns.join(', ') })}</li>
            {check.ignored.length > 0 && <li>{t('retail.import.ignored', { list: check.ignored.join(', ') })}</li>}
          </ul>
          {check.sample.length > 0 && (
            <>
              <p className="mb-1">{t('retail.import.example')}</p>
              <ul className="pos-hint">{check.sample.map((line) => <li key={line}>{line}</li>)}</ul>
            </>
          )}
          <div className="d-flex flex-wrap gap-2">
            {check.new > 0 && (
              <button type="button" className="btn btn-primary px-3" disabled={busy} onClick={add}>{t('retail.import.add', { count: check.new })}</button>
            )}
            <button type="button" className="btn btn-outline-secondary px-3" disabled={busy} onClick={cancel}>{t('common.cancel')}</button>
          </div>
        </section>
      )}
    </details>
  );
}
