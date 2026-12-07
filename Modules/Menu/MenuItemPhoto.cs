using System;
using System.ComponentModel.DataAnnotations;

namespace POSSystem.Models
{
    // Uploaded or Pixabay photo stored with a menu item (at most 300 KB).
    public class MenuItemPhoto
    {
        public int MenuItemId { get; set; }
        public int TenantId { get; set; }
        public int OutletId { get; set; }

        [MaxLength(30)]
        public string ContentType { get; set; } = string.Empty;

        public byte[] Bytes { get; set; } = Array.Empty<byte>();

        [MaxLength(100)]
        public string? Credit { get; set; }

        [MaxLength(300)]
        public string? CreditUrl { get; set; }

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}
