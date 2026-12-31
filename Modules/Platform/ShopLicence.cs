using System;
using System.ComponentModel.DataAnnotations;
using Microsoft.EntityFrameworkCore;

namespace POSSystem.Models
{
    // One licence sold to one shop. It belongs to the platform owner, not to a restaurant, so it has no tenant.
    public class ShopLicence
    {
        public int Id { get; set; }
        // What the shop owner types in, like POS-7KQ2M-X4TNB-C9WRD-3HFZ6.
        public string Key { get; set; } = "";
        public string Customer { get; set; } = "";
        public string Plan { get; set; } = "trial"; // trial or yearly
        public DateTime PaidUntil { get; set; }
        public bool Revoked { get; set; }
        // The first PC that renews with this key keeps it. Another PC is refused until the owner resets this.
        public string? DeviceId { get; set; }
        public DateTime? LastSeenAt { get; set; }
        public string? LastVersion { get; set; }
        // Automatic updates for this shop: auto (empty means auto), paused, or pinned to PinnedVersion.
        public string UpdateMode { get; set; } = "auto";
        public string? PinnedVersion { get; set; }
        // A one-time password reset code for the shop owner (only its hash is kept), valid until OwnerResetExpires.
        public string? OwnerResetHash { get; set; }
        public DateTime? OwnerResetExpires { get; set; }
        public DateTime CreatedAt { get; set; }
        // Cloud restaurant whose menu this shop PC copies (the cloud is the boss); empty = the shop edits its own menu.
        public int? TenantId { get; set; }
        // SELF1 (owner, 25 Dec 2026): a shop that started its free trial by itself. Type decides the price of a year.
        [MaxLength(20)] public string? Phone { get; set; }
        [MaxLength(200)] public string? OwnerName { get; set; }
        [MaxLength(200)] public string? Email { get; set; }
        [MaxLength(30)] public string? Type { get; set; }
        public bool SelfStarted { get; set; }
        // A fingerprint of the Windows installation: one free trial for a PC.
        [MaxLength(64)] public string? Machine { get; set; }
        // OFFA9: phone = the offline Android app (PhoneLicence.cs), which also has the plan "monthly"; empty = a shop PC.
        [MaxLength(20)] public string? Product { get; set; }
    }

    // SELF1: a year that a shop PC paid by UPI. "claimed" counts at once; the platform owner confirms or rejects it.
    [Index(nameof(LicenceId))]
    public class ShopLicencePayment
    {
        public int Id { get; set; }
        public int LicenceId { get; set; }
        [Precision(12, 2)] public decimal Amount { get; set; }
        [MaxLength(10)] public string Status { get; set; } = "claimed";
        public DateTime ClaimedAt { get; set; }
        public DateTime? DecidedAt { get; set; }
        public DateTime PaidTo { get; set; }
        // What a rejected payment goes back to.
        public DateTime PreviousPaidUntil { get; set; }
        [MaxLength(20)] public string PreviousPlan { get; set; } = "trial";
    }
}
