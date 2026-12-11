using System.ComponentModel.DataAnnotations;

namespace POSSystem.Models
{
    // ADD1 (Mahesh, 10 Dec): a group of choices made once and attached to many dishes, e.g. Crust (choose exactly 1)
    // or Toppings (up to 3). MinChoices 1 + MaxChoices 1 = choose exactly 1; MinChoices 0 + MaxChoices 3 = up to 3.
    public class AddOnGroup : TenantEntity
    {
        // Menu sync: id of the cloud row this was copied from (empty = made on this PC).
        public int? CloudId { get; set; }

        [Key]
        public int Id { get; set; }

        [MaxLength(40)]
        public string Name { get; set; } = string.Empty;

        public int MinChoices { get; set; }
        public int MaxChoices { get; set; } = 1;
        public int SortOrder { get; set; }
        public bool IsAvailable { get; set; } = true;
    }

    // One choice of a group, e.g. Thin crust (+0) or Olives (+20). Its price is added to the order line.
    public class AddOnChoice : TenantEntity
    {
        public int? CloudId { get; set; }

        [Key]
        public int Id { get; set; }
        public int AddOnGroupId { get; set; }

        [MaxLength(40)]
        public string Name { get; set; } = string.Empty;

        public decimal Price { get; set; }
        public int SortOrder { get; set; }
        public bool IsAvailable { get; set; } = true;
    }

    // The price of a choice for one size of the dish, matched by the size name (case ignored), e.g. Olives on a Large pizza = 40.
    // No row for the chosen size = the choice's own price.
    public class AddOnChoiceSizePrice : TenantEntity
    {
        [Key]
        public int Id { get; set; }
        public int AddOnChoiceId { get; set; }

        [MaxLength(40)]
        public string SizeName { get; set; } = string.Empty;

        public decimal Price { get; set; }
    }

    // A group attached to a dish; SortOrder is the order of the groups in the dish's dialog.
    public class MenuItemAddOnGroup : TenantEntity
    {
        [Key]
        public int Id { get; set; }
        public int MenuItemId { get; set; }
        public int AddOnGroupId { get; set; }
        public int SortOrder { get; set; }
    }
}
