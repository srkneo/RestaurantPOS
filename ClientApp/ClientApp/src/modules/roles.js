// M5: who may open which screen. One list for the router, the menu and the module registry.
export const POS_ROLES = ['cashier', 'manager', 'admin'];
// Captain mode: waiters use only the POS screen (take orders, add rounds), never billing.
export const CAPTAIN_ROLES = [...POS_ROLES, 'waiter'];
export const KITCHEN_ROLES = ['kitchen', 'manager', 'admin'];
export const ADMIN_ROLES = ['admin'];
export const MENU_ROLES = ['admin', 'manager'];
export const STOCK_ROLES = ['admin', 'manager', 'cashier', 'kitchen'];
export const PLATFORM_ROLES = ['platform'];
// PASS1 (owner, 24 Dec 2026): who may change the own password (not the kitchen screen, a shared device).
// FEED1 (owner, 25 Dec 2026): everybody who works with the software may write to its makers.
export const FEEDBACK_ROLES = ['cashier', 'waiter', 'kitchen', 'accountant', 'manager', 'admin'];
export const PASSWORD_ROLES = ['cashier', 'waiter', 'accountant', 'admin', 'manager'];
