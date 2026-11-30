using POSSystem.Models;

namespace POSSystem.Inventory
{
    // ST5a: a menu item sold straight from stock (a dairy sells paneer as it is). Each sale takes exactly the amount sold
    // from this one stock item (100 g -> 0.1 kg, 2 pieces -> 2), no recipe needed. An item has either a recipe or a link, never both.
    public class StockLink : TenantEntity
    {
        public int Id { get; set; }
        public int MenuItemId { get; set; }
        public int StockItemId { get; set; }
    }
}
