// PRN7b: where an order is, for the order list and the kitchen screen: 'Takeaway · Ravi', just 'Takeaway' when the order
// has no customer name (no lone dot), or 'Table 4'.
export function orderWhere(t, order) {
  if (order?.orderType === 'Takeaway') {
    const name = String(order.customerName ?? '').trim();
    return name ? t('pos.takeawayName', { name }) : t('pos.takeaway');
  }
  return t('pos.tableName', { number: order?.table?.tableNumber ?? order?.tableId });
}
