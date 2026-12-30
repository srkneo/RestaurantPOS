import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n/I18nContext';
import { useToast } from '../ui/ToastContext';
import { onPhoneAlone } from '../phone/where';
import StateMessage from '../ui/StateMessage';
import { readErrors, send, Field } from '../ui/forms';
import '../components/OrderHistory.css';
import './StaffPage.css';
import FormDialog from '../ui/FormDialog';
import ConfirmDialog from '../ui/ConfirmDialog';

export default function TablesPage() {
    const t = useT();
    const { showToast } = useToast();

    const [tables, setTables] = useState([]);
    const [loadState, setLoadState] = useState('loading');
    const [mode, setMode] = useState(null);
    const [current, setCurrent] = useState(null);
    const [form, setForm] = useState({ tableNumber: '', sortOrder: '0', isActive: true, section: '' });
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(null);
    const [blocked, setBlocked] = useState('');

    const load = useCallback(async () => {
        try {
            const res = await fetch('/api/admin/tables');
            if (res.ok) {
                setTables(await res.json());
                setLoadState('ready');
            } else if (res.status === 403) {
                // C7d: a business without tables gets the server's plan message; no Add table, no QR codes, no Try again.
                const body = await res.json().catch(() => null);
                setBlocked((body && body.message) || '');
                setLoadState('blocked');
            } else {
                setLoadState('error');
            }
        } catch (error) {
            setLoadState('error');
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const handleTableNumberChange = (e) => {
        setForm({ ...form, tableNumber: e.target.value });
    };

    const handleSortOrderChange = (e) => {
        setForm({ ...form, sortOrder: e.target.value });
    };

    // TBL1 (Mahesh, 13 Dec 2026): floor or section for the table view; the names already used are offered as suggestions.
    const handleSectionChange = (e) => {
        setForm({ ...form, section: e.target.value });
    };
    const sections = [...new Set(tables.map((tb) => (tb.section ?? '').trim()).filter(Boolean))];

    const handleIsActiveChange = (e) => {
        setForm({ ...form, isActive: e.target.checked });
    };

    const submit = async () => {
        if (form.tableNumber.trim() === '') {
            setErrors({ tablenumber: t('tables.numberRequired') });
            return;
        }

        const body = {
            tableNumber: form.tableNumber.trim(),
            sortOrder: Number(form.sortOrder) || 0,
            isActive: form.isActive,
            // TBL1: no section is sent when the box is empty; the server then saves none.
            section: form.section.trim() || undefined
        };

        setBusy(true);
        let res;
        if (mode === 'add') {
            res = await send('/api/admin/tables', 'POST', body);
        } else {
            res = await send(`/api/admin/tables/${current.id}`, 'PUT', body);
        }

        if (!res.ok) {
            setErrors(await readErrors(res));
        } else {
            showToast(t('tables.saved'));
            setMode(null);
            load();
        }
        setBusy(false);
    };

    const confirmDelete = async () => {
        const table = deleting;
        setDeleting(null);
        const res = await send(`/api/admin/tables/${table.id}`, 'DELETE').catch(() => null);
        if (res?.ok) {
            showToast(t('tables.deleted', { name: table.tableNumber }));
            load();
        } else if (res?.status === 409) {
            showToast(t('tables.cannotDelete'), 'error');
        } else {
            showToast(t('common.error'), 'error');
        }
    };

    return (
        <main className="pos-page">
            <div className="pos-page-head">
                <h1>{t('tables.title')}</h1>
                {loadState !== 'blocked' && (
                    <>
                        {!onPhoneAlone() && <Link className="btn btn-outline-primary px-3 ms-auto me-2" to="/admin/tables/qr">{t('qr.link')}</Link>}
                        <button className="btn btn-primary px-3" onClick={() => {
                            setMode('add');
                            setCurrent(null);
                            setErrors({});
                            setForm({ tableNumber: '', sortOrder: String(tables.length + 1), isActive: true, section: '' });
                        }}>
                            {t('tables.add')}
                        </button>
                    </>
                )}
            </div>

            {loadState === 'loading' && <StateMessage kind="loading" />}
            {loadState === 'error' && <StateMessage kind="error" onRetry={load} />}
            {loadState === 'blocked' && <StateMessage kind="error" message={blocked || undefined} />}
            {loadState === 'ready' && tables.length === 0 && <StateMessage kind="empty" message={t('tables.empty')} />}

            {loadState === 'ready' && tables.length > 0 && (
                <div className="pos-card table-responsive pos-cards-wrap">
                    <table className="table align-middle pos-cards-table">
                        <thead>
                            <tr>
                                <th>{t('tables.number')}</th>
                                <th>{t('tables.position')}</th>
                                <th>{t('tables.section')}</th>
                                <th>{t('staff.status')}</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {tables.map(table => (
                                <tr key={table.id}>
                                    <td className="fw-semibold pos-cards-head-cell pos-wrap-cell">{table.tableNumber}</td>
                                    <td className="text-nowrap" data-label={t('tables.position')}>{table.sortOrder}</td>
                                    <td className="pos-wrap-cell" data-label={t('tables.section')}>{table.section ?? ''}</td>
                                    <td data-label={t('staff.status')}>
                                        <span className={`pos-status ${table.isActive ? 'pos-status-active' : 'pos-status-inactive'}`}>
                                            {table.isActive ? t('tables.inUse') : t('tables.notInUse')}
                                        </span>
                                    </td>
                                    <td className="pos-cards-actions-cell">
                                        <div className="d-flex flex-wrap gap-2 justify-content-end">
                                            <button className="btn btn-outline-secondary btn-sm px-3" onClick={() => {
                                                setMode('edit');
                                                setCurrent(table);
                                                setErrors({});
                                                setForm({ tableNumber: table.tableNumber, sortOrder: String(table.sortOrder), isActive: table.isActive, section: table.section ?? '' });
                                            }}>
                                                {t('tables.edit')}
                                            </button>
                                            {!table.used && (
                                                <button className="btn btn-outline-danger btn-sm px-3" onClick={() => setDeleting(table)}>
                                                    {t('tables.delete')}
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            <FormDialog
                open={mode !== null}
                title={mode === 'add' ? t('tables.add') : t('tables.editTitle', { name: current?.tableNumber ?? '' })}
                submitLabel={t('staff.save')}
                busy={busy}
                error={errors.general !== undefined ? (errors.general || t('common.error')) : null}
                onCancel={() => setMode(null)}
                onSubmit={submit}
            >
                <Field id="table-number" label={t('tables.number')} error={errors.tablenumber}>
                    <input id="table-number" className="form-control" maxLength={20} value={form.tableNumber} onChange={handleTableNumberChange} />
                </Field>
                <Field id="table-position" label={t('tables.position')}>
                    <input id="table-position" type="number" className="form-control" value={form.sortOrder} onChange={handleSortOrderChange} />
                </Field>
                <Field id="table-section" label={t('tables.section')} error={errors.section} hint={t('tables.sectionHint')}>
                    <input id="table-section" className="form-control" maxLength={40} list="table-sections" autoComplete="off"
                        value={form.section} onChange={handleSectionChange} />
                    <datalist id="table-sections">
                        {sections.map((s) => <option key={s} value={s} />)}
                    </datalist>
                </Field>
                <div className="pos-check">
                    <input id="table-active" type="checkbox" className="form-check-input" checked={form.isActive} onChange={handleIsActiveChange} />
                    <label htmlFor="table-active" className="mb-0 fw-semibold">{t('tables.inUse')}</label>
                </div>
            </FormDialog>

            <ConfirmDialog open={!!deleting} title={t('tables.deleteTitle', { name: deleting?.tableNumber ?? '' })} message={t('tables.deleteHint')}
                confirmLabel={t('tables.delete')} danger onCancel={() => setDeleting(null)} onConfirm={confirmDelete} />
        </main>
    );
}
