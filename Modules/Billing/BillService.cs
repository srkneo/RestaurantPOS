using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Interfaces;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Billing
{
    public record BillLineDto(string ItemName, int Quantity, decimal UnitPrice, decimal TaxRate, decimal Amount, decimal Discount,
        decimal TaxableValue, decimal Cgst, decimal Sgst, string? Options = null, string? ChargeKind = null, bool Complimentary = false, decimal OfferDiscount = 0m);
    public record PaymentDto(int Id, string Method, decimal Amount, decimal? Tendered, decimal? Change, string? Reference, DateTime ReceivedAt);
    public record StoreOnBill(string RestaurantName, string OutletName, string? Address, string? Phone, string? Gstin, string? Fssai, string? Footer,
        string? Header = null);
    public record BillDto(int Id, int OrderId, string InvoiceNumber, string Title, string? TaxNote, DateTime IssuedAt, DateOnly BusinessDate,
        string TaxMode, bool PricesIncludeTax, string Status, string OrderLabel, int TokenNumber, string? CustomerName, string? CustomerPhone,
        decimal ItemsTotal, decimal Discount, decimal TaxableValue, decimal Cgst, decimal Sgst, decimal RoundOff, decimal Total,
        string? VoidReason, DateTime? VoidedAt, int PrintCount, int Version, StoreOnBill Store,
        IReadOnlyList<BillLineDto> Lines, IReadOnlyList<TaxSummaryRow> TaxSummary,
        decimal AmountPaid, decimal AmountDue, DateTime? PaidAt, IReadOnlyList<PaymentDto> Payments,
        DateTime? CreditedAt = null, string? VoidApprovedBy = null, string? ShareToken = null,
        string? BuyerGstin = null, string? BuyerAddress = null, string? Sac = null, bool NeedsBuyerDetails = false,
        string? CashierName = null, string? WaiterName = null, int? PointsEarned = null, int? PointsBalance = null,
        string? DeliveryAddress = null, decimal PackingCharge = 0m, decimal DeliveryCharge = 0m, decimal ComplimentaryValue = 0m, string? ComplimentaryReason = null,
        decimal BuyOneGetOneValue = 0m, string? DiscountCategoryName = null, decimal? DiscountCategoryPercent = null, string? DiscountReason = null,
        string? CouponCode = null, string? CustomerGroupName = null, decimal? CustomerGroupPercent = null,
        int? DueCustomerId = null, DateTime? DueAt = null, int? Guests = null);
    public record BillSummaryDto(int Id, int OrderId, string InvoiceNumber, DateTime IssuedAt, string OrderLabel, int TokenNumber,
        decimal Total, string Status, int Version);

    // CHG1a: PackingCharge and DeliveryCharge change (or with 0 remove) the outlet's charge on this one bill.
    // BOGO1a/BOGO2: ApplyBuyOneGetOne defaults to on (null/omitted = true) so marked dishes get Buy 1 Get 1 automatically; pass false to skip on one bill.
    public record CreateBillRequest(decimal? DiscountPercent, decimal? DiscountAmount, string? ApproverPin = null,
        decimal? PackingCharge = null, decimal? DeliveryCharge = null, bool? ApplyBuyOneGetOne = null,
        int? DiscountCategoryId = null, string? DiscountReason = null, string? CouponCode = null, bool UseGroupDiscount = false);
    public record VoidBillRequest(string? Reason, int Version, string? ApproverPin = null);
    public record BillingSettingsDto(string TaxMode, bool PricesIncludeTax, string BillPrefix, string? UpiId = null, string? UpiName = null,
        int PaperWidth = 80, string PrintLanguage = "en", decimal? SmallChangeLimit = null, bool? SpecifiedPremises = null,
        bool? LogoOnBill = null, bool? BillQrOnBill = null, bool? PicturesOnBill = null);
    public record PrintSettingsDto(int PaperWidth, string PrintLanguage, bool UpiReady, bool ReviewReady = false, bool FeedbackReady = false, bool ReprintNeedsPin = true,
        decimal SmallChangeLimit = 5m, bool TokensReady = false, bool LogoOnBill = false, bool BillQrOnBill = false, bool PicturesOnBill = false);
    public record AddPaymentRequest(string? Method, decimal Amount, decimal? Tendered, string? Reference, int Version);
    public record SetBillPhoneRequest(string? Phone);
    public record SetBillBuyerRequest(string? Gstin, string? Name, string? Address, int Version);
    public record UpiLinkDto(string Link, decimal Amount, string UpiId);
    // PRN7b: the texts behind the bill's QR codes (null = that QR is not on the bill), for plain-text printing.
    public record BillQrTextsDto(string? Upi, string? Feedback, string? Review, string? BillLink);

    public class BillExistsException : Exception
    {
        public int BillId { get; }
        public BillExistsException(int billId) : base("This order already has a bill.") => BillId = billId;
    }

    // Thrown by the order service when a billed order is changed.
    public class BilledOrderException : OrderStateException
    {
        public BilledOrderException() : base("This order has a bill. Void the bill first to change the order.") { }
        public BilledOrderException(string message) : base(message) { }
    }

    public class BillService
    {
        public const string CompositionNote = "Composition taxable person, not eligible to collect tax on supplies";
        // GST1a3a: notes printed on the bill and the messages of the outside-GST and specified-premises rules.
        public const string OutsideGstNote = "Items outside GST (alcohol): no GST charged; state VAT rules apply.";
        public const string SpecifiedPremisesNote = "Specified premises (hotel room tariff above Rs 7,500 a day): GST 18%.";
        public const string MixedGstMessage = "Dishes outside GST (such as alcohol) cannot be on a GST bill with other dishes. Bill them on their own bill.";
        public const string SpecifiedPremisesModeMessage = "Specified premises needs the tax mode Regular.";

        public static string? TaxNoteOf(Bill b) => b.TaxMode == TaxMode.Composition ? CompositionNote
            : b.OutsideGst ? OutsideGstNote
            : b.SpecifiedPremises && b.TaxMode == TaxMode.Regular ? SpecifiedPremisesNote
            : null;
        private readonly AppDbContext _db;
        private readonly IConfiguration _config;
        private readonly LicenceService _licence;

        public BillService(AppDbContext db, IConfiguration config, LicenceService licence)
        {
            _db = db;
            _config = config;
            _licence = licence;
        }

        // C7b2 / FIX10: capability check following the C6 rule: own list (C3) AND plan (C4) AND, on a shop PC, the signed lease (C5).
        public static async Task<bool> HasCapabilityFor(AppDbContext db, Microsoft.Extensions.Configuration.IConfiguration config,
            LicenceService licence, int tenantId, string key)
        {
            var tenant = await db.Tenants.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId);
            if (tenant == null) return true;
            if (!PlanCapabilities.Has(tenant, config, key)) return false;
            var lease = await licence.LeaseCapabilities();
            return lease == null || lease.Contains(key);
        }

        public Task<bool> HasCapability(string key) => HasCapabilityFor(_db, _config, _licence, _db.CurrentTenantId, key);

        private Task<bool> LoyaltyAllowed() => HasCapability(Capabilities.Loyalty);

        public static string TitleFor(TaxMode mode) => mode switch
        {
            TaxMode.Regular => "Tax Invoice",
            TaxMode.Composition => "Bill of Supply",
            _ => "Bill"
        };

        // checkDiscount gets the discount as a percent of the items before the bill is made, and can refuse it.
        // BILL1a1: the name QR orders carry as TakenBy (QrOrdering.TakenBy); such orders have no waiter on the bill.
        public const string QrGuestTakenBy = "QR (guest)";

        // BILL1a1: a staff name for the bill: trimmed, at most 100 characters, null when empty (the line is not printed).
        public static string? StaffNameOnBill(string? name)
        {
            if (string.IsNullOrWhiteSpace(name)) return null;
            var trimmed = name.Trim();
            return trimmed.Length <= 100 ? trimmed : trimmed[..100];
        }

        // cashierName: display name of the staff member making the bill (BILL1a1), kept on the bill for reprints.
        public async Task<Bill> CreateBill(int orderId, CreateBillRequest request, Func<decimal, Task>? checkDiscount = null, string? cashierName = null)
        {
            var order = await _db.KitchenOrders.Include(o => o.Items).Include(o => o.Table).FirstOrDefaultAsync(o => o.Id == orderId)
                ?? throw new KeyNotFoundException("Order not found.");
            if (order.Status == OrderStatus.Cancelled) throw new ArgumentException("A cancelled order cannot be billed.");
            if (order.Items.Count == 0) throw new ArgumentException("The order has no items.");
            var existing = await _db.Bills.Where(b => b.KitchenOrderId == orderId && b.Status != BillStatus.Void).Select(b => (int?)b.Id).FirstOrDefaultAsync();
            if (existing.HasValue) throw new BillExistsException(existing.Value);

            var outlet = await _db.Outlets.FirstAsync(o => o.Id == _db.CurrentOutletId && o.TenantId == _db.CurrentTenantId);
            var tenant = await _db.Tenants.FirstAsync(t => t.Id == _db.CurrentTenantId);
            var settings = outlet.GetSettings();
            if (settings.TaxMode != TaxMode.None && string.IsNullOrWhiteSpace(outlet.Gstin))
                throw new ArgumentException("Add your GSTIN in Store first, or set the tax mode to No GST.");

            var menuIds = order.Items.Select(i => i.MenuItemId).Distinct().ToList();
            var rates = await _db.MenuItems.Where(m => menuIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, m => m.TaxRate);
            // GST1a3a: dishes outside GST (alcohol, state VAT) go on their own bill: no GST, no GSTIN, never mixed with GST dishes.
            var outsideIds = await _db.MenuItems.Where(m => menuIds.Contains(m.Id) && m.OutsideGst).Select(m => m.Id).ToListAsync();
            var outsideOnly = false;
            if (settings.TaxMode != TaxMode.None && outsideIds.Count > 0)
            {
                if (order.Items.Any(i => !outsideIds.Contains(i.MenuItemId))) throw new ArgumentException(MixedGstMessage);
                outsideOnly = true;
            }
            var taxMode = outsideOnly ? TaxMode.None : settings.TaxMode;
            var ordered = order.Items.OrderBy(i => i.Id).ToList();
            var inputs = ordered
                .Select(i => new BillLineInput(POSSystem.Menu.MenuOptions.BillName(i), i.Quantity, Complimentary.PriceOf(i),
                    taxMode == TaxMode.Regular ? rates.GetValueOrDefault(i.MenuItemId, 5m) : 0m))
                .ToList();
            var itemsTotal = inputs.Sum(i => BillCalculator.Paise(i.Quantity * i.UnitPrice));
            // BOGO1a/BOGO2: an owner-set offer (on unless explicitly false), so the cashier limit below only looks at the discount on what is left after it.
            var applyBogo = request.ApplyBuyOneGetOne ?? true;
            var offers = applyBogo ? await BuyOneGetOne.OffersFor(_db, ordered) : new decimal[ordered.Count];
            var leftAfterOffers = itemsTotal - offers.Sum();
            // CATD1a: a discount on one category is worked out on that category's value and shared only over its lines.
            var category = await CategoryDiscount.For(_db, request, ordered);
            var discountBase = category == null ? leftAfterOffers : CategoryDiscount.ValueOf(inputs, offers, category.Lines);
            if (category != null && request.DiscountAmount > discountBase)
                throw new ArgumentException($"The discount is more than the {category.Name} dishes on this bill ({discountBase.ToString("0.00", CultureInfo.InvariantCulture)}).");
            // CPN1a2: one discount per bill; a coupon or the guest's group discount is set by the owner, so no cashier limit.
            var offer = await OfferDiscounts.For(_db, request, order, discountBase,
                BusinessClock.BusinessDate(DateTime.UtcNow, outlet.TimeZone, outlet.BusinessDayStartHour), HasCapability);
            var discount = offer?.Amount ?? DiscountOf(request, discountBase);
            if (category != null && discount <= 0) throw new ArgumentException("Give the category discount in percent or rupees.");
            if (offer == null && checkDiscount != null && discount > 0 && discountBase > 0) await checkDiscount(discount * 100m / discountBase);
            var totals = BillCalculator.Calculate(inputs, taxMode, settings.PricesIncludeTax, discount, offers, category?.Lines);
            var charges = ChargesFor(order.OrderType, settings, request.PackingCharge, request.DeliveryCharge);
            // COMP2: a whole order on the house carries no packing or delivery charge either.
            if (Complimentary.AllFree(order)) charges = new List<ChargeInput>();
            var (charged, chargeLines) = BillCalculator.AddCharges(totals, charges, taxMode, settings.PricesIncludeTax);

            var now = DateTime.UtcNow;
            var businessDate = BusinessClock.BusinessDate(now, outlet.TimeZone, outlet.BusinessDayStartHour);
            var financialYear = BillNumbers.FinancialYearOf(businessDate);

            var bill = new Bill
            {
                KitchenOrderId = order.Id,
                FinancialYear = financialYear,
                BusinessDate = businessDate,
                IssuedAt = now,
                TaxMode = taxMode,
                OutsideGst = outsideOnly,
                SpecifiedPremises = taxMode == TaxMode.Regular && settings.SpecifiedPremises,
                PricesIncludeTax = settings.PricesIncludeTax,
                ItemsTotal = totals.ItemsTotal,
                Discount = totals.Discount,
                TaxableValue = charged.TaxableValue,
                Cgst = charged.Cgst,
                Sgst = charged.Sgst,
                RoundOff = charged.RoundOff,
                Total = charged.Total,
                BuyOneGetOne = applyBogo,
                BuyOneGetOneValue = totals.OfferTotal,
                DiscountCategoryId = category?.Id,
                DiscountCategoryName = category?.Name,
                DiscountCategoryPercent = category != null ? request.DiscountPercent : null,
                DiscountReason = category?.Reason,
                CouponId = offer?.CouponId,
                CouponCode = offer?.CouponCode,
                CustomerGroupName = offer?.GroupName,
                CustomerGroupPercent = offer?.GroupPercent,
                PackingCharge = charges.Where(c => c.Kind == PackingKind).Sum(c => BillCalculator.Paise(c.Amount)),
                DeliveryCharge = charges.Where(c => c.Kind == DeliveryKind).Sum(c => BillCalculator.Paise(c.Amount)),
                OrderLabel = order.OrderType switch
                {
                    OrderType.DineIn => order.Table != null ? $"Table {order.Table.TableNumber}" : "Dine-in",
                    OrderType.Delivery => "Delivery",
                    _ => "Takeaway"
                },
                TokenNumber = order.TokenNumber,
                CustomerName = order.CustomerName,
                CustomerPhone = order.CustomerPhone,
                DeliveryAddress = order.DeliveryAddress,
                Guests = order.OrderType == OrderType.DineIn ? order.Guests : null,
                CashierName = StaffNameOnBill(cashierName),
                WaiterName = order.OrderType == OrderType.DineIn && order.TakenBy != QrGuestTakenBy ? StaffNameOnBill(order.TakenBy) : null,
                RestaurantName = tenant.Name,
                OutletName = outlet.Name,
                Address = outlet.Address,
                Phone = outlet.Phone,
                Gstin = outsideOnly ? null : outlet.Gstin,
                Fssai = outlet.Fssai,
                Footer = outlet.ReceiptFooter,
                Header = outlet.ReceiptHeader,
                Lines = totals.Lines.Select((l, n) => new BillLine
                {
                    TenantId = _db.CurrentTenantId,
                    Options = ordered[n].Options,
                    Complimentary = ordered[n].Complimentary,
                    OfferDiscount = l.Offer,
                    ItemName = l.Name,
                    Quantity = l.Quantity,
                    UnitPrice = l.UnitPrice,
                    TaxRate = l.TaxRate,
                    Amount = l.Amount,
                    Discount = l.Discount,
                    TaxableValue = l.TaxableValue,
                    Cgst = l.Cgst,
                    Sgst = l.Sgst
                }).ToList()
            };

            foreach (var chargeLine in ChargeBillLines(chargeLines, charges, _db.CurrentTenantId)) bill.Lines.Add(chargeLine);
            // COMP1a: complimentary value and reason; a fully complimentary bill of 0 is Paid at once.
            Complimentary.Apply(bill, order);

            // Number and bill are saved together: if saving fails, the number is not used up.
            await using var tx = _db.Database.IsRelational() ? await _db.Database.BeginTransactionAsync() : null;
            bill.Sequence = await NextNumber(financialYear);
            bill.InvoiceNumber = BillNumbers.Format(settings.BillPrefix, financialYear, bill.Sequence);
            _db.Bills.Add(bill);
            await _db.SaveChangesAsync();
            if (tx != null) await tx.CommitAsync();
            // ADV1a: an advance order's advance becomes "Advance" payments on its bill.
            return await AdvanceService.UseOnBill(_db, this, bill);
        }

        // New items on an order whose bill is printed but not paid: the same bill (same invoice number) is worked out
        // again with its tax mode and discount, and its version goes up so screens print it again. The audit log keeps
        // the old and new totals. Bills with any payment are never changed this way.
        public static async Task RefreshUnpaid(AppDbContext db, Bill bill, KitchenOrder order)
        {
            if (bill.Status != BillStatus.Unpaid || bill.Payments.Count > 0)
                throw new InvalidOperationException("Only an unpaid bill without payments can take more items.");
            var menuIds = order.Items.Select(i => i.MenuItemId).Distinct().ToList();
            var rates = await db.MenuItems.Where(m => menuIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, m => m.TaxRate);
            // GST1a3a: a GST bill takes no dish outside GST, and an outside-GST bill takes only such dishes.
            var outsideIds = await db.MenuItems.Where(m => menuIds.Contains(m.Id) && m.OutsideGst).Select(m => m.Id).ToListAsync();
            if (bill.OutsideGst ? order.Items.Any(i => !outsideIds.Contains(i.MenuItemId)) : bill.TaxMode != TaxMode.None && outsideIds.Count > 0)
                throw new ArgumentException(MixedGstMessage);
            var ordered = order.Items.OrderBy(i => i.Id == 0 ? int.MaxValue : i.Id).ToList();
            var inputs = ordered
                .Select(i => new BillLineInput(POSSystem.Menu.MenuOptions.BillName(i), i.Quantity, Complimentary.PriceOf(i),
                    bill.TaxMode == TaxMode.Regular ? rates.GetValueOrDefault(i.MenuItemId, 5m) : 0m))
                .ToList();
            var itemsTotal = inputs.Sum(i => BillCalculator.Paise(i.Quantity * i.UnitPrice));
            // BOGO1a: a bill made with buy one get one keeps it for the new items too.
            var offers = bill.BuyOneGetOne ? await BuyOneGetOne.OffersFor(db, ordered) : new decimal[ordered.Count];
            // CATD1a: a category discount stays on its category's lines when more items come.
            var discountOn = bill.DiscountCategoryId is { } discountCategory ? await CategoryDiscount.LinesOf(db, ordered, discountCategory) : null;
            var discountRoom = discountOn == null ? itemsTotal - offers.Sum() : CategoryDiscount.ValueOf(inputs, offers, discountOn);
            var totals = BillCalculator.Calculate(inputs, bill.TaxMode, bill.PricesIncludeTax, Math.Min(bill.Discount, discountRoom), offers, discountOn);

            db.BillLines.RemoveRange(bill.Lines);
            bill.Lines = totals.Lines.Select((l, n) => new BillLine
            {
                TenantId = bill.TenantId,
                Options = ordered[n].Options,
                Complimentary = ordered[n].Complimentary,
                OfferDiscount = l.Offer,
                ItemName = l.Name,
                Quantity = l.Quantity,
                UnitPrice = l.UnitPrice,
                TaxRate = l.TaxRate,
                Amount = l.Amount,
                Discount = l.Discount,
                TaxableValue = l.TaxableValue,
                Cgst = l.Cgst,
                Sgst = l.Sgst
            }).ToList();
            // CHG1a: the bill keeps its own charges when more items come.
            // COMP2: a whole order on the house carries no packing or delivery charge either.
            var allFree = Complimentary.AllFree(order);
            var charges = allFree ? new List<ChargeInput>() : SavedCharges(bill);
            if (allFree) { bill.PackingCharge = 0m; bill.DeliveryCharge = 0m; }
            var (charged, chargeLines) = BillCalculator.AddCharges(totals, charges, bill.TaxMode, bill.PricesIncludeTax);
            foreach (var chargeLine in ChargeBillLines(chargeLines, charges, bill.TenantId)) bill.Lines.Add(chargeLine);
            bill.ItemsTotal = totals.ItemsTotal;
            bill.Discount = totals.Discount;
            bill.BuyOneGetOneValue = totals.OfferTotal;
            bill.TaxableValue = charged.TaxableValue;
            bill.Cgst = charged.Cgst;
            bill.Sgst = charged.Sgst;
            bill.RoundOff = charged.RoundOff;
            bill.Total = charged.Total;
            Complimentary.Apply(bill, order);
            bill.Version++;
        }

        public async Task<Bill> VoidBill(int id, VoidBillRequest request, string? approvedBy = null)
        {
            var bill = await Load(id) ?? throw new KeyNotFoundException("Bill not found.");
            if (bill.Version != request.Version) throw new OrderConflictException("This bill was changed on another screen.");
            if (bill.Status == BillStatus.Void) throw new ArgumentException("This bill is already void.");
            if (bill.CreditedAt != null) throw new ArgumentException("This bill has a credit note and cannot be voided.");
            var reason = request.Reason?.Trim();
            if (string.IsNullOrEmpty(reason)) throw new ArgumentException("Give a reason for voiding the bill.");
            if (reason.Length > 200) throw new ArgumentException("The reason can be at most 200 characters.");

            bill.Status = BillStatus.Void;
            bill.VoidReason = reason;
            bill.VoidApprovedBy = approvedBy;
            bill.VoidedAt = DateTime.UtcNow;
            await global::POSSystem.Loyalty.LoyaltyRules.ReverseAsync(_db, bill);
            // CPN1a2: a counted coupon use is given back; the count and the void are saved together.
            await using var tx = bill.CouponUseCounted && _db.Database.IsRelational() ? await _db.Database.BeginTransactionAsync() : null;
            await OfferDiscounts.GiveBackUse(_db, bill);
            bill.Version++;
            await _db.SaveChangesAsync();
            if (tx != null) await tx.CommitAsync();
            return bill;
        }

        public Task<Bill?> GetBill(int id) => Load(id);

        public Task<Bill?> GetActiveBillForOrder(int orderId) =>
            _db.Bills.Include(b => b.Lines).Include(b => b.Payments).FirstOrDefaultAsync(b => b.KitchenOrderId == orderId && b.Status != BillStatus.Void);

        private Task<Bill?> Load(int id) => _db.Bills.Include(b => b.Lines).Include(b => b.Payments).FirstOrDefaultAsync(b => b.Id == id);

        public static decimal PaidOf(Bill b) => b.Payments.Sum(p => p.Amount);
        public static decimal DueOf(Bill b) => b.Status == BillStatus.Void ? 0m : Math.Max(b.Total - PaidOf(b), 0m);

        // Records money received. Cash may be more than due (change is given back); UPI must be at most what is due.
        // ADV1a: fromAdvance is set only by AdvanceService.UseOnBill; nobody can pick "Advance" through the API.
        public async Task<Bill> AddPayment(int billId, AddPaymentRequest request, bool fromAdvance = false)
        {
            var bill = await Load(billId) ?? throw new KeyNotFoundException("Bill not found.");
            if (bill.Version != request.Version) throw new OrderConflictException("This bill was changed on another screen.");
            if (bill.Status == BillStatus.Void) throw new ArgumentException("This bill is void.");
            if (bill.CreditedAt != null) throw new ArgumentException("This bill has a credit note.");
            if (bill.Status == BillStatus.Paid) throw new ArgumentException("This bill is already paid.");
            if (NeedsBuyerDetails(bill) && !fromAdvance) throw new ArgumentException(LargeBillMessage);
            if (!Enum.TryParse<PaymentMethod>(request.Method, true, out var method) || int.TryParse(request.Method, out _) || method == PaymentMethod.Card
                || (method == PaymentMethod.Advance && !fromAdvance))
                throw new ArgumentException("Choose Cash or UPI.");
            // C7b2: paying with points needs the loyalty capability; checked before every other points rule.
            if (method == PaymentMethod.Points && !await LoyaltyAllowed())
                throw new ArgumentException(CapabilityFilter.Message(Capabilities.Loyalty));

            var due = DueOf(bill);
            var amount = BillCalculator.Paise(request.Amount);
            if (amount <= 0) throw new ArgumentException("Enter an amount above 0.");
            if (amount > due) throw new ArgumentException($"Only {due.ToString("0.00", CultureInfo.InvariantCulture)} is due on this bill.");
            if (method == PaymentMethod.Waived)
            {
                var outlet = await _db.Outlets.FirstAsync(o => o.Id == bill.OutletId);
                var limit = outlet.GetSettings().SmallChangeLimit;
                if (limit <= 0) throw new ArgumentException("Waiving small change is turned off for this outlet.");
                if (!bill.Payments.Any(p => p.Method != PaymentMethod.Waived)) throw new ArgumentException("Take the payment first, then waive the small change that is left.");
                if (amount != due) throw new ArgumentException("Waive exactly the amount still due.");
                if (amount > limit) throw new ArgumentException($"Only up to {limit.ToString("0.##", CultureInfo.InvariantCulture)} rupees of small change can be waived.");
            }
            var reference = request.Reference?.Trim();
            if (reference is { Length: > 40 }) throw new ArgumentException("The reference can be at most 40 characters.");

            var pointsUsed = method == PaymentMethod.Points ? await global::POSSystem.Loyalty.LoyaltyRules.RedeemAsync(_db, bill, amount) : 0;
            decimal? tendered = null, change = null;
            if (method == PaymentMethod.Cash && request.Tendered.HasValue)
            {
                tendered = BillCalculator.Paise(request.Tendered.Value);
                if (tendered < amount) throw new ArgumentException("The cash received is less than the amount.");
                change = tendered - amount;
            }

            bill.Payments.Add(new BillPayment
            {
                TenantId = _db.CurrentTenantId,
                Method = method,
                Amount = amount,
                Tendered = tendered,
                Change = change,
                Reference = pointsUsed > 0 ? $"{pointsUsed} points" : string.IsNullOrEmpty(reference) ? null : reference,
                ReceivedAt = DateTime.UtcNow,
                ReceivedBy = _db.CurrentUserId
            });
            // CPN1a2: a coupon's use is counted when its bill is paid; the count and the payment are saved together.
            var paidNow = PaidOf(bill) >= bill.Total;
            await using var tx = paidNow && bill.CouponId != null && _db.Database.IsRelational() ? await _db.Database.BeginTransactionAsync() : null;
            if (paidNow)
            {
                bill.Status = BillStatus.Paid;
                bill.PaidAt = DateTime.UtcNow;
                // C7b2: no points and no visit when the business does not have loyalty.
                await OfferDiscounts.TakeUse(_db, bill);
                if (await LoyaltyAllowed()) await global::POSSystem.Loyalty.LoyaltyRules.EarnAsync(_db, bill);
            }
            bill.Version++;
            await _db.SaveChangesAsync();
            if (tx != null) await tx.CommitAsync();
            return bill;
        }

        // WA1: clean an Indian 10-digit mobile starting 6-9 (optional +91, 91, 0 prefix, spaces/dashes); null if invalid.
        public static string? CleanIndianMobile(string? phone)
        {
            if (string.IsNullOrWhiteSpace(phone)) return null;
            var compact = Regex.Replace(phone.Trim(), @"[\s-]+", "");
            if (compact.StartsWith("+91", StringComparison.Ordinal)) compact = compact[3..];
            else if (compact.Length == 12 && compact.StartsWith("91", StringComparison.Ordinal)) compact = compact[2..];
            else if (compact.Length == 11 && compact.StartsWith("0", StringComparison.Ordinal)) compact = compact[1..];
            return Regex.IsMatch(compact, @"^[6-9]\d{9}$") ? compact : null;
        }

        // WA1: save the customer's WhatsApp mobile number on this bill only (no order or loyalty table changes).
        public async Task<Bill> SetCustomerPhone(int billId, string? rawPhone)
        {
            var bill = await Load(billId) ?? throw new KeyNotFoundException("Bill not found.");
            var phone = CleanIndianMobile(rawPhone) ?? throw new ArgumentException("Enter a 10-digit mobile number.");
            bill.CustomerPhone = phone;
            await _db.SaveChangesAsync();
            return bill;
        }

        // GST1a1: customer GST details (B2B). SAC 996331 = restaurant service; it is shown on bills that carry the customer's GSTIN.
        public const string RestaurantSac = "996331";
        public const decimal LargeBillLimit = 50000m;
        public const string LargeBillMessage = "Bills of Rs 50,000 or more need the customer's name and address (GST rule). Add them under Customer GST details.";
        private static readonly Regex BuyerGstinPattern = new(@"^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$", RegexOptions.None, TimeSpan.FromSeconds(1));

        // GST rule 46: a GST bill with a taxable value of Rs 50,000 or more names the customer and their address.
        public static bool NeedsBuyerDetails(Bill b) => b.TaxMode != TaxMode.None && b.Status == BillStatus.Unpaid && b.TaxableValue >= LargeBillLimit
            && (string.IsNullOrWhiteSpace(b.CustomerName) || string.IsNullOrWhiteSpace(b.BuyerAddress));

        // Saves the customer's GSTIN, name and address on an unpaid bill. Empty values clear them.
        public async Task<Bill> SetBuyer(int billId, SetBillBuyerRequest request)
        {
            var bill = await Load(billId) ?? throw new KeyNotFoundException("Bill not found.");
            if (bill.Version != request.Version) throw new OrderConflictException("This bill was changed on another screen.");
            if (bill.Status == BillStatus.Void) throw new ArgumentException("This bill is void.");
            if (bill.CreditedAt != null) throw new ArgumentException("This bill has a credit note.");
            if (bill.Status == BillStatus.Paid) throw new ArgumentException("A paid bill cannot be changed. Make a credit note instead.");
            var (gstin, name, address) = CleanBuyer(request, bill);
            bill.BuyerGstin = gstin;
            bill.CustomerName = name;
            bill.BuyerAddress = address;
            bill.Version++;
            await _db.SaveChangesAsync();
            return bill;
        }

        private static (string? Gstin, string? Name, string? Address) CleanBuyer(SetBillBuyerRequest request, Bill bill)
        {
            var gstin = TrimToNull(request.Gstin)?.ToUpperInvariant();
            var name = TrimToNull(request.Name);
            var address = TrimToNull(request.Address);
            if (name is { Length: > 100 }) throw new ArgumentException("The name can be at most 100 characters.");
            if (address is { Length: > 300 }) throw new ArgumentException("The address can be at most 300 characters.");
            if (gstin == null) return (null, name, address);
            if (!BuyerGstinPattern.IsMatch(gstin)) throw new ArgumentException("Enter a valid 15-character GSTIN, e.g. 24AAACC1206D1ZM.");
            if (name == null || address == null) throw new ArgumentException("A bill with the customer's GSTIN needs their name and address.");
            if (string.Equals(gstin, bill.Gstin, StringComparison.Ordinal)) throw new ArgumentException("This is your own GSTIN. Enter the customer's GSTIN.");
            if (bill.TaxMode == TaxMode.None) throw new ArgumentException("This bill has no GST, so a customer GSTIN cannot be added.");
            return (gstin, name, address);
        }

        private static string? TrimToNull(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        // upi://pay link for the amount still due; any UPI app reads it from the QR code.
        public async Task<UpiLinkDto> UpiLink(int billId)
        {
            var bill = await Load(billId) ?? throw new KeyNotFoundException("Bill not found.");
            var outlet = await _db.Outlets.FirstAsync(o => o.Id == _db.CurrentOutletId && o.TenantId == _db.CurrentTenantId);
            var settings = outlet.GetSettings();
            if (string.IsNullOrWhiteSpace(settings.UpiId)) throw new ArgumentException("Add your UPI ID in billing settings first.");
            var due = DueOf(bill);
            if (due <= 0) throw new ArgumentException("Nothing is due on this bill.");
            var name = string.IsNullOrWhiteSpace(settings.UpiName) ? bill.RestaurantName : settings.UpiName;
            var link = BuildUpiLink(settings.UpiId, name, due, bill.InvoiceNumber);
            return new UpiLinkDto(link, due, settings.UpiId);
        }

        public static string BuildUpiLink(string upiId, string payeeName, decimal amount, string note) =>
            "upi://pay?pa=" + upiId +
            "&pn=" + Uri.EscapeDataString(payeeName) +
            "&am=" + amount.ToString("0.00", CultureInfo.InvariantCulture) +
            "&cu=INR" +
            "&tn=" + Uri.EscapeDataString(note);

        public async Task<List<Bill>> GetBills(DateOnly? businessDate)
        {
            var date = businessDate ?? await Today();
            return await _db.Bills.Where(b => b.OutletId == _db.CurrentOutletId && b.BusinessDate == date)
                .OrderByDescending(b => b.Sequence).ToListAsync();
        }

        public async Task<DateOnly> Today()
        {
            var outlet = await _db.Outlets.FirstAsync(o => o.Id == _db.CurrentOutletId && o.TenantId == _db.CurrentTenantId);
            return BusinessClock.BusinessDate(DateTime.UtcNow, outlet.TimeZone, outlet.BusinessDayStartHour);
        }

        // CHG1a: packing and delivery charges.
        public const string PackingKind = "Packing";
        public const string DeliveryKind = "Delivery";
        public const string PackingName = "Packing charge";
        public const string DeliveryName = "Delivery charge";
        public const string ChargesDineInMessage = "Packing and delivery charges are only for takeaway and delivery orders.";
        public const string DeliveryChargeOnlyMessage = "A delivery charge is only for delivery orders.";
        public const string PackingRangeMessage = "The packing charge must be from 0 to 500.";
        public const string DeliveryRangeMessage = "The delivery charge must be from 0 to 1000.";

        // The charges for a new bill: the outlet's amounts, or the cashier's for this bill (0 removes one). Dine-in never has any.
        public static List<ChargeInput> ChargesFor(OrderType type, OutletSettings settings, decimal? packing, decimal? delivery)
        {
            if (packing is < 0m or > OutletSettings.MaxPackingCharge) throw new ArgumentException(PackingRangeMessage);
            if (delivery is < 0m or > OutletSettings.MaxDeliveryCharge) throw new ArgumentException(DeliveryRangeMessage);
            if (type == OrderType.DineIn && (packing > 0m || delivery > 0m)) throw new ArgumentException(ChargesDineInMessage);
            if (type == OrderType.Takeaway && delivery > 0m) throw new ArgumentException(DeliveryChargeOnlyMessage);
            var list = new List<ChargeInput>();
            if (type == OrderType.DineIn) return list;
            var packingAmount = BillCalculator.Paise(packing ?? Math.Clamp(settings.PackingCharge, 0m, OutletSettings.MaxPackingCharge));
            if (packingAmount > 0) list.Add(new ChargeInput(PackingKind, PackingName, packingAmount));
            if (type == OrderType.Delivery)
            {
                var deliveryAmount = BillCalculator.Paise(delivery ?? Math.Clamp(settings.DeliveryCharge, 0m, OutletSettings.MaxDeliveryCharge));
                if (deliveryAmount > 0) list.Add(new ChargeInput(DeliveryKind, DeliveryName, deliveryAmount));
            }
            return list;
        }

        private static List<ChargeInput> SavedCharges(Bill bill)
        {
            var list = new List<ChargeInput>();
            if (bill.PackingCharge > 0) list.Add(new ChargeInput(PackingKind, PackingName, bill.PackingCharge));
            if (bill.DeliveryCharge > 0) list.Add(new ChargeInput(DeliveryKind, DeliveryName, bill.DeliveryCharge));
            return list;
        }

        private static IEnumerable<BillLine> ChargeBillLines(IReadOnlyList<BillLineResult> lines, IReadOnlyList<ChargeInput> charges, int tenantId) =>
            lines.Select((l, n) => new BillLine
            {
                TenantId = tenantId,
                ChargeKind = charges[n].Kind,
                ItemName = l.Name,
                Quantity = l.Quantity,
                UnitPrice = l.UnitPrice,
                TaxRate = l.TaxRate,
                Amount = l.Amount,
                Discount = 0m,
                TaxableValue = l.TaxableValue,
                Cgst = l.Cgst,
                Sgst = l.Sgst
            });

        public static decimal DiscountOf(CreateBillRequest request, decimal itemsTotal)
        {
            if (request.DiscountPercent.HasValue && request.DiscountAmount.HasValue)
                throw new ArgumentException("Give a discount in percent or in rupees, not both.");
            if (request.DiscountPercent is { } percent)
            {
                if (percent < 0 || percent > 100) throw new ArgumentException("The discount percent must be between 0 and 100.");
                return BillCalculator.Paise(itemsTotal * percent / 100m);
            }
            if (request.DiscountAmount is { } amount)
            {
                if (amount < 0 || amount > itemsTotal) throw new ArgumentException("The discount must be between 0 and the items total.");
                return BillCalculator.Paise(amount);
            }
            return 0m;
        }

        // On PostgreSQL one statement raises the counter and locks its row until the bill is saved.
        private async Task<int> NextNumber(int financialYear)
        {
            var tenantId = _db.CurrentTenantId;
            var outletId = _db.CurrentOutletId;
            if (_db.Database.IsRelational())
            {
                var numbers = await _db.Database.SqlQuery<int>($@"
                    INSERT INTO billing.""BillCounters"" (""TenantId"", ""OutletId"", ""FinancialYear"", ""LastNumber"")
                    VALUES ({tenantId}, {outletId}, {financialYear}, 1)
                    ON CONFLICT (""TenantId"", ""OutletId"", ""FinancialYear"")
                    DO UPDATE SET ""LastNumber"" = ""BillCounters"".""LastNumber"" + 1
                    RETURNING ""LastNumber"" AS ""Value""").ToListAsync();
                return numbers.Single();
            }

            var max = await _db.Bills.Where(b => b.OutletId == outletId && b.FinancialYear == financialYear).Select(b => (int?)b.Sequence).MaxAsync();
            return (max ?? 0) + 1;
        }

        public static BillDto ToDto(Bill b) => new(
            b.Id, b.KitchenOrderId, b.InvoiceNumber, TitleFor(b.TaxMode), TaxNoteOf(b),
            b.IssuedAt, b.BusinessDate, b.TaxMode.ToString(), b.PricesIncludeTax, b.Status.ToString(), b.OrderLabel, b.TokenNumber,
            b.CustomerName, b.CustomerPhone, b.ItemsTotal, b.Discount, b.TaxableValue, b.Cgst, b.Sgst, b.RoundOff, b.Total,
            b.VoidReason, b.VoidedAt, b.PrintCount, b.Version,
            new StoreOnBill(b.RestaurantName, b.OutletName, b.Address, b.Phone, b.Gstin, b.Fssai, b.Footer, b.Header),
            b.Lines.OrderBy(l => l.Id).Select(l => new BillLineDto(l.ItemName, l.Quantity, l.UnitPrice, l.TaxRate, l.Amount, l.Discount,
                l.TaxableValue, l.Cgst, l.Sgst, l.Options, l.ChargeKind, l.Complimentary, l.OfferDiscount)).ToList(),
            b.TaxMode == TaxMode.Regular ? BillCalculator.TaxSummary(b.Lines) : Array.Empty<TaxSummaryRow>(),
            PaidOf(b), DueOf(b), b.PaidAt,
            b.Payments.OrderBy(p => p.Id).Select(p => new PaymentDto(p.Id, p.Method.ToString(), p.Amount, p.Tendered, p.Change, p.Reference, p.ReceivedAt)).ToList(),
            b.CreditedAt, b.VoidApprovedBy, null, b.BuyerGstin, b.BuyerAddress,
            string.IsNullOrEmpty(b.BuyerGstin) ? null : RestaurantSac, NeedsBuyerDetails(b), b.CashierName, b.WaiterName,
            b.PointsEarned, b.PointsBalance, b.DeliveryAddress, b.PackingCharge, b.DeliveryCharge, b.ComplimentaryValue, b.ComplimentaryReason,
            b.BuyOneGetOneValue, b.DiscountCategoryName, b.DiscountCategoryPercent, b.DiscountReason,
            b.CouponCode, b.CustomerGroupName, b.CustomerGroupPercent, b.DueCustomerId, b.DueAt, b.Guests);

        public static BillSummaryDto ToSummary(Bill b) =>
            new(b.Id, b.KitchenOrderId, b.InvoiceNumber, b.IssuedAt, b.OrderLabel, b.TokenNumber, b.Total, b.Status.ToString(), b.Version);

        // ---------- Billing settings ----------

        public static BillingSettingsDto SettingsOf(Outlet outlet)
        {
            var s = outlet.GetSettings();
            return new BillingSettingsDto(s.TaxMode.ToString(), s.PricesIncludeTax, s.BillPrefix, s.UpiId, s.UpiName, s.PaperWidth, s.PrintLanguage, s.SmallChangeLimit,
                s.SpecifiedPremises, s.LogoOnBill, s.BillQrOnBill, s.PicturesOnBill);
        }

        public static PrintSettingsDto PrintSettingsOf(Outlet outlet)
        {
            var s = outlet.GetSettings();
            return new PrintSettingsDto(s.PaperWidth, s.PrintLanguage, !string.IsNullOrWhiteSpace(s.UpiId), !string.IsNullOrWhiteSpace(s.GoogleReviewUrl), s.FeedbackOnBill, s.ReprintNeedsPin,
                s.SmallChangeLimit, false, s.LogoOnBill, s.BillQrOnBill, s.PicturesOnBill);
        }

        // Counts prints; the second and later prints of a bill are marked DUPLICATE on paper.
        public async Task<int> MarkPrinted(int billId)
        {
            var bill = await _db.Bills.FirstOrDefaultAsync(b => b.Id == billId) ?? throw new KeyNotFoundException("Bill not found.");
            bill.PrintCount++;
            await _db.SaveChangesAsync();
            return bill.PrintCount;
        }

        public static Dictionary<string, string[]> ValidateSettings(BillingSettingsDto dto)
        {
            var errors = new Dictionary<string, string[]>();
            if (!Enum.TryParse<TaxMode>(dto.TaxMode, true, out _) || int.TryParse(dto.TaxMode, out _))
                errors["taxmode"] = new[] { "Choose Regular, Composition or None." };
            if (string.IsNullOrWhiteSpace(dto.BillPrefix) || !Regex.IsMatch(dto.BillPrefix.Trim().ToUpperInvariant(), "^[A-Z0-9]{1,3}$"))
                errors["billprefix"] = new[] { "Use 1 to 3 letters or digits, for example INV." };
            if (!string.IsNullOrWhiteSpace(dto.UpiId) && !Regex.IsMatch(dto.UpiId.Trim(), @"^[A-Za-z0-9._-]{2,200}@[A-Za-z][A-Za-z0-9]{1,63}$"))
                errors["upiid"] = new[] { "Enter a UPI ID like yourname@okaxis." };
            if (dto.UpiName is { Length: > 50 })
                errors["upiname"] = new[] { "The name for UPI can be at most 50 characters." };
            if (dto.PaperWidth != 58 && dto.PaperWidth != 80)
                errors["paperwidth"] = new[] { "Choose 58 mm or 80 mm paper." };
            if (dto.PrintLanguage != "en" && dto.PrintLanguage != "gu" && dto.PrintLanguage != "hi")
                errors["printlanguage"] = new[] { "Choose English (en), Gujarati (gu) or Hindi (hi)." };
            if (dto.SmallChangeLimit is < 0m or > 20m)
                errors["smallchangelimit"] = new[] { "Small change can be from 0 (off) to 20 rupees." };
            if (dto.SpecifiedPremises == true && !string.Equals(dto.TaxMode?.Trim(), "Regular", StringComparison.OrdinalIgnoreCase))
                errors["specifiedpremises"] = new[] { SpecifiedPremisesModeMessage };
            return errors;
        }

        public static void ApplySettings(Outlet outlet, BillingSettingsDto dto)
        {
            var s = outlet.GetSettings();
            s.TaxMode = Enum.Parse<TaxMode>(dto.TaxMode, true);
            s.PricesIncludeTax = dto.PricesIncludeTax;
            s.BillPrefix = dto.BillPrefix.Trim().ToUpperInvariant();
            s.UpiId = string.IsNullOrWhiteSpace(dto.UpiId) ? null : dto.UpiId.Trim();
            s.UpiName = string.IsNullOrWhiteSpace(dto.UpiName) ? null : dto.UpiName.Trim();
            s.PaperWidth = dto.PaperWidth;
            s.PrintLanguage = dto.PrintLanguage;
            // Left out by older screens: keep what is saved.
            if (dto.SmallChangeLimit is { } limit) s.SmallChangeLimit = Math.Round(limit, 0, MidpointRounding.AwayFromZero);
            // GST1a3a: left out by older screens = keep; only a Regular GST outlet can be specified premises.
            if (dto.SpecifiedPremises is { } premises) s.SpecifiedPremises = premises;
            if (s.TaxMode != TaxMode.Regular) s.SpecifiedPremises = false;
            // BILL1b1: left out by older screens = keep.
            if (dto.LogoOnBill is { } logoOnBill) s.LogoOnBill = logoOnBill;
            if (dto.BillQrOnBill is { } billQrOnBill) s.BillQrOnBill = billQrOnBill;
            // PRN7b: left out by older screens = keep.
            if (dto.PicturesOnBill is { } picturesOnBill) s.PicturesOnBill = picturesOnBill;
            outlet.Settings = s.ToJson();
        }
    }
}
