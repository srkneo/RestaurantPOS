using System.ComponentModel.DataAnnotations;

namespace POSSystem.Models
{
    public class RestaurantTable : TenantEntity
    {
        [Key]
        public int Id { get; set; }

        [MaxLength(20)]
        public string TableNumber { get; set; } = string.Empty;

        public string QRCodeString { get; set; } = string.Empty;

        // Secret token in the table's QR code for guest ordering (made on first use, renewable). Never the plain table number.
        public string? OrderToken { get; set; }

        // Tables not in use are hidden from the POS but kept, so old orders still show their table.
        public bool IsActive { get; set; } = true;

        public int SortOrder { get; set; }

        // TBL1 (Mahesh, 13 Dec 2026): the floor or section the table is in (Ground floor, Basement, Party hall), so the
        // table view can group the tables. Empty = no section.
        [MaxLength(40)]
        public string? Section { get; set; }
    }
}
