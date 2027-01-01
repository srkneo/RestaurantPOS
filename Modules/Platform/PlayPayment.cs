using System;
using System.ComponentModel.DataAnnotations;
using Microsoft.EntityFrameworkCore;

namespace POSSystem.Models
{
    // OFFA9b: how the offline Android app is paid. One row, Id 1; the platform owner fills it in at /platform/licences.
    public class PlaySetup
    {
        public int Id { get; set; }
        // Off until the owner has put the app in the Play Store and typed what is needed.
        public bool On { get; set; }
        [MaxLength(150)] public string Package { get; set; } = PlayDefaults.Package;
        [MaxLength(40)] public string Product { get; set; } = PlayDefaults.Product;
        [MaxLength(63)] public string Monthly { get; set; } = PlayDefaults.Monthly;
        [MaxLength(63)] public string Yearly { get; set; } = PlayDefaults.Yearly;
        [MaxLength(320)] public string? Account { get; set; }
        // The key of the service account, encrypted (Data Protection). It is never sent to a page.
        public string? SecretKey { get; set; }
        // The prices for a phone that pays by UPI; empty: PhoneLicence.Price.
        [Precision(12, 2)] public decimal? MonthPrice { get; set; }
        [Precision(12, 2)] public decimal? YearPrice { get; set; }
        [MaxLength(300)] public string? Problem { get; set; }
        public DateTime? ProblemAt { get; set; }
        public DateTime UpdatedAt { get; set; }
    }

    public static class PlayDefaults
    {
        public const string Package = "in.vyompos.offline";
        public const string Product = "offline_pos";
        public const string Monthly = "monthly";
        public const string Yearly = "yearly";
    }

    // One subscription in the Play Store. It belongs to one licence for ever.
    [Index(nameof(TokenHash), IsUnique = true), Index(nameof(LicenceId))]
    public class PlayPayment
    {
        public int Id { get; set; }
        public int LicenceId { get; set; }
        [MaxLength(64)] public string TokenHash { get; set; } = "";
        [MaxLength(2000)] public string Token { get; set; } = "";
        [MaxLength(20)] public string Plan { get; set; } = PlayDefaults.Monthly;
        [MaxLength(40)] public string State { get; set; } = "";
        public DateTime Expires { get; set; }
        public bool Renews { get; set; }
        // Google gives the money back when nobody says within 3 days that the payment arrived.
        public bool Acknowledged { get; set; }
        // Another payment took over (from a month to a year), or Google does not know it any more: not asked again.
        public bool Closed { get; set; }
        public DateTime CheckedAt { get; set; }
        public DateTime CreatedAt { get; set; }
    }
}
