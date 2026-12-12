import React from 'react';

// A titled table of the Reports page (one region per table): first column left, the others right-aligned.
// Moved out of ReportsPage.jsx by GST1b2 so the GST section uses the same table.
export default function ReportTable({ title, head, rows, empty }) {
  return (
    <section className="pos-card p-3" aria-label={title}>
      <h2 className="h5">{title}</h2>
      {rows.length === 0 ? <p className="pos-hint mb-0">{empty}</p> : (
        <div className="table-responsive">
          <table className="table align-middle mb-0">
            <thead>
              <tr>{head.map((h, i) => <th key={h} scope="col" className={i === 0 ? '' : 'text-end'}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>{r.cells.map((c, i) => <td key={head[i]} className={i === 0 ? '' : 'text-end'}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
