import { CAPTAIN_ROLES, POS_ROLES } from '../modules/roles';

// TBL1 (Mahesh, 13 Dec 2026): the table view puts tables under their floor or section (Ground floor, Party hall).
// Same name in other capitals = same section. Sections keep the order of their first table; tables with no section come last.
export function groupTables(tables) {
  const groups = [];
  const byKey = new Map();
  for (const table of tables ?? []) {
    const name = (table.section ?? '').trim();
    const key = name.toLowerCase();
    let group = byKey.get(key);
    if (!group) {
      group = { name, tables: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.tables.push(table);
  }
  return [...groups.filter((g) => g.name), ...groups.filter((g) => !g.name)];
}

// TBL1: the small icon buttons under a table tile. To add one, add a line here (key, icon from ui/Icon, words, who may use it,
// on which table states) and handle its key in TableViewPage. Waiters do not bill, so print and payment are for the till roles.
export const TILE_ACTIONS = [
  { key: 'view', icon: 'eye', label: 'tableView.viewOrder', roles: CAPTAIN_ROLES, when: ['Occupied', 'Billed'] },
  { key: 'print', icon: 'print', label: 'tableView.printBill', roles: POS_ROLES, when: ['Occupied'] },
  // MOVE1b: a KOT round or some items to another table (not once the bill is printed).
  { key: 'move', icon: 'right-left', label: 'tableView.moveItems', roles: CAPTAIN_ROLES, when: ['Occupied'] },
  { key: 'pay', icon: 'cash-register', label: 'tableView.takePayment', roles: POS_ROLES, when: ['Billed'] },
  // SETTLE1: settle the printed bill in one small window (cash with change, UPI, tip, pay later).
  { key: 'settle', icon: 'circle-check', label: 'tableView.settle', roles: POS_ROLES, when: ['Billed'] },
  { key: 'left', icon: 'right-from-bracket', label: 'pos.customerLeftAt', roles: CAPTAIN_ROLES, when: ['Paid'] },
];

// TABLE2 (Mahesh, 18 Dec 2026): waits before Table view loads again when the server could not be reached at all.
export const NETWORK_RETRIES = [3000, 6000];

export function tileActions(status, roles) {
  const mine = roles ?? [];
  return TILE_ACTIONS.filter((a) => a.when.includes(status) && a.roles.some((r) => mine.includes(r)));
}
