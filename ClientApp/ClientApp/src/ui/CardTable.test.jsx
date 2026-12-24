// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import CardTable from './CardTable';

afterEach(cleanup);

function Customers({ rows, owes = 'Owes' }) {
  return (
    <CardTable className="mb-3" data-testid="box">
      <table className="table">
        <thead><tr><th>Customer</th><th>{owes}</th><th></th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={3}>Nobody yet</td></tr>}
          {rows.map((r) => <tr key={r}><td>{r}</td><td>₹50</td><td><button type="button">Take payment</button></td></tr>)}
        </tbody>
      </table>
    </CardTable>
  );
}

describe('PHONE1 a table that is a list of cards on a phone', () => {
  it('labels every value with the words of its column; the name is the title and the buttons are the last row', () => {
    render(<Customers rows={['Ramesh']} />);
    expect(screen.getByTestId('box')).toHaveClass('pos-card', 'table-responsive', 'pos-cards-wrap', 'mb-3');
    expect(screen.getByRole('table')).toHaveClass('table', 'pos-cards-table');
    const [name, owes, buttons] = screen.getAllByRole('cell');
    expect(name.dataset).toMatchObject({ card: 'title', label: 'Customer' });
    expect(owes).toHaveAttribute('data-label', 'Owes');
    expect(owes).not.toHaveAttribute('data-card');
    expect(buttons.dataset.card).toBe('buttons');
    expect(buttons).not.toHaveAttribute('data-label');
  });

  it('also labels a row that comes later, and follows the language', () => {
    const { rerender } = render(<Customers rows={['Ramesh']} />);
    rerender(<Customers rows={['Ramesh', 'Sita']} owes="બાકી" />);
    expect(screen.getAllByRole('cell').filter((c) => c.dataset.label === 'બાકી')).toHaveLength(2);
  });

  it('leaves a message over the whole width alone (negative)', () => {
    render(<Customers rows={[]} />);
    expect(Object.keys(screen.getByRole('cell').dataset)).toEqual([]);
  });
});
