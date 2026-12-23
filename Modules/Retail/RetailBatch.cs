using System;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // P7-04a (Mahesh, 15 Dec 2026): a batch of one grocery product with its expiry date, from a supplier bill line or
    // typed in for stock already on the shelf. Quantity is what came in; WrittenOff is what was taken out of this batch as
    // wastage. How much is left is worked out from the stock on hand, oldest expiry sold first (RetailBatches).
    public class RetailBatch : TenantEntity
    {
        public int Id { get; set; }
        public int RetailProductId { get; set; }
        [MaxLength(40)] public string? BatchNo { get; set; }
        public DateOnly ExpiryDate { get; set; }
        public decimal Quantity { get; set; }
        public decimal WrittenOff { get; set; }
        // The supplier bill the batch came on; empty for a batch typed in for stock already in the shop.
        public int? RetailPurchaseId { get; set; }
        public RetailPurchase? Purchase { get; set; }
    }
}
