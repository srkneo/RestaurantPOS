using System.ComponentModel.DataAnnotations;

namespace POSSystem.Models
{
    // MENU2a (Mahesh, 13 Dec 2026): a named menu of the outlet (Lunch, Bar, Party) made of categories.
    // A category can be in several menus. No menus = every category, as before.
    public class MenuCard : TenantEntity
    {
        [Key]
        public int Id { get; set; }

        [MaxLength(40)]
        public string Name { get; set; } = string.Empty;

        public int SortOrder { get; set; }
        public bool IsActive { get; set; } = true;
    }

    // MENU2a: one category in one menu.
    public class MenuCardCategory : TenantEntity
    {
        public int MenuCardId { get; set; }
        public int CategoryId { get; set; }
    }
}
