using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using POSSystem.Data;
using POSSystem.Integrations;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    // One line as the reader saw it. Quantity has the free goods in it, Rate is for one, after discount and before GST.
    public sealed record BillPhotoLine(string Name, string? Barcode, decimal Quantity, decimal Rate, decimal? Mrp, decimal? GstRate, string? BatchNo, DateOnly? ExpiryDate);
    public sealed record BillPhoto(string? Supplier, string? Gstin, string? BillNo, DateOnly? BillDate, decimal? Total, IReadOnlyList<BillPhotoLine> Lines);

    public sealed record BillPhotoChoiceDto(int Id, string Name);
    // Product: sure enough to fill in. Choices: near names to pick from.
    public sealed record BillPhotoLineDto(string Name, decimal Quantity, decimal Rate, decimal? Mrp, decimal? GstRate, string? BatchNo, DateOnly? ExpiryDate, RetailProductDto? Product, IReadOnlyList<BillPhotoChoiceDto> Choices);
    public sealed record BillPhotoDto(string? Supplier, string? Gstin, string? BillNo, DateOnly? BillDate, decimal? Total, IReadOnlyList<BillPhotoLineDto> Lines, int LeftToday);
    public sealed record BillNameRequest(string? Name, int ProductId);
    public sealed record BillNamesRequest(List<BillNameRequest>? Names);

    // Reads a supplier's bill from photos. Replaced by a fake in tests.
    public interface IBillPhotoReader
    {
        Task<BillPhoto> ReadAsync(IReadOnlyList<PhotoFile> photos, CancellationToken ct);
    }

    // SBP1 (owner, 23 Dec 2026): the supplier's paper bill is photographed instead of typed. Nothing is saved until the owner has checked the
    // lines and pressed Save bill.
    public sealed class GeminiBillPhotoReader : IBillPhotoReader
    {
        private const string Reader = "bill reader";
        private readonly GeminiPhotos _photos;

        public GeminiBillPhotoReader(HttpClient http, IConfiguration config) => _photos = new GeminiPhotos(http, config, Reader);

        public const string Prompt =
            "These photos are the pages of one supplier's bill (GST invoice or cash memo) to a shop in India, in order. Read it exactly.\n" +
            "Rules:\n" +
            "- supplier: the name of the seller at the top, not the buyer. gstin: the seller's GSTIN. billNo: the bill or invoice number. billDate: as YYYY-MM-DD.\n" +
            "- total: the final amount to pay.\n" +
            "- lines: every product, one entry for each printed row. name exactly as printed, with the pack size, in the same script; do not translate.\n" +
            "- quantity: how many the buyer pays for, in the smallest unit that has a price. freeQuantity: free pieces of the same product (scheme), else 0.\n" +
            "- rate: the price of one before discount and before GST. amount: the value of the row after its discount and before GST (taxable value); 0 when it is not printed.\n" +
            "- mrp: the printed MRP of one, else 0. gstRate: the GST percent of the row (CGST plus SGST, or IGST), -1 when it is not printed.\n" +
            "- barcode: only a printed EAN or UPC number, never the HSN code. batchNo and expiry (YYYY-MM-DD or YYYY-MM) only when printed.\n" +
            "- Use an empty string or 0 for what is not on the bill. Never invent a product, a price or a number. Leave out totals, freight, round off and tax rows.";

        private static readonly object Text = new { type = "STRING" };
        private static readonly object Number = new { type = "NUMBER" };
        private static readonly object Shape = new
        {
            type = "OBJECT",
            properties = new
            {
                supplier = Text, gstin = Text, billNo = Text, billDate = Text, total = Number,
                lines = new
                {
                    type = "ARRAY",
                    items = new
                    {
                        type = "OBJECT",
                        properties = new { name = Text, barcode = Text, quantity = Number, freeQuantity = Number, rate = Number, amount = Number, mrp = Number, gstRate = Number, batchNo = Text, expiry = Text },
                        required = new[] { "name", "quantity", "rate" }
                    }
                }
            },
            required = new[] { "supplier", "billNo", "lines" }
        };

        public async Task<BillPhoto> ReadAsync(IReadOnlyList<PhotoFile> photos, CancellationToken ct) => Parse(await _photos.AskAsync(Prompt, Shape, photos, ct));

        public static BillPhoto Parse(string body)
        {
            using var answer = GeminiPhotos.Answer(body, Reader);
            var bill = answer.RootElement;
            string? Str(JsonElement e, string name, int max)
            {
                var text = e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? string.Join(' ', (v.GetString() ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)) : "";
                return text.Length == 0 ? null : text.Length <= max ? text : text[..max].TrimEnd();
            }
            decimal Num(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDecimal(out var n) ? n : 0m;

            var lines = new List<BillPhotoLine>();
            if (bill.TryGetProperty("lines", out var rows) && rows.ValueKind == JsonValueKind.Array)
                foreach (var row in rows.EnumerateArray().Take(200))
                {
                    var name = Str(row, "name", 200);
                    var (paid, free, rate, amount, mrp) = (Num(row, "quantity"), Math.Max(0m, Num(row, "freeQuantity")), Num(row, "rate"), Num(row, "amount"), Num(row, "mrp"));
                    if (name == null || paid <= 0 || paid + free > 1_000_000m) continue;
                    // Free goods make each piece cheaper; without a printed value of the row the rate counts.
                    var value = amount > 0 ? amount : paid * rate;
                    var one = decimal.Round(value / (paid + free), 2, MidpointRounding.AwayFromZero);
                    if (one <= 0 || one > 1_000_000m) continue;
                    var gst = row.TryGetProperty("gstRate", out _) ? Num(row, "gstRate") : -1m;
                    var barcode = Str(row, "barcode", 20);
                    lines.Add(new BillPhotoLine(name, barcode != null && barcode.Length >= 8 && barcode.All(char.IsAsciiDigit) ? barcode : null, paid + free, one,
                        mrp > 0 && mrp <= 1_000_000m ? decimal.Round(mrp, 2) : null, gst is >= 0 and <= 40 ? gst : null, Str(row, "batchNo", 40), Day(Str(row, "expiry", 10), endOfMonth: true)));
                }
            return new BillPhoto(Str(bill, "supplier", 100), Str(bill, "gstin", 15), Str(bill, "billNo", 40), Day(Str(bill, "billDate", 10), endOfMonth: false), Num(bill, "total") is > 0 and var total ? total : null, lines);
        }

        // An expiry printed as month and year is the last day of that month.
        private static DateOnly? Day(string? text, bool endOfMonth) =>
            DateOnly.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) ? day
            : endOfMonth && DateOnly.TryParseExact(text + "-01", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var month) ? month.AddMonths(1).AddDays(-1) : null;
    }

    // Finds the shop's own product for a name on a supplier's bill.
    public static class BillNameMatch
    {
        public const double Sure = 0.75;
        public const double Near = 0.34;

        private static readonly Dictionary<string, string> Units = new()
        {
            ["gm"] = "g", ["gms"] = "g", ["gram"] = "g", ["grams"] = "g", ["kgs"] = "kg", ["ltr"] = "l", ["ltrs"] = "l", ["lt"] = "l", ["litre"] = "l", ["liter"] = "l", ["mls"] = "ml",
            ["ગ્રામ"] = "g", ["ग्राम"] = "g", ["કિલો"] = "kg", ["કિગ્રા"] = "kg", ["किलो"] = "kg", ["किग्रा"] = "kg", ["લિટર"] = "l", ["लीटर"] = "l", ["મિલી"] = "ml", ["मिली"] = "ml",
        };

        // "AMUL BUTTER 100GM" and "Amul Butter 100 g" are the same words.
        public static HashSet<string> Words(string? name)
        {
            var text = new StringBuilder();
            var before = ' ';
            foreach (var c in (name ?? "").ToLowerInvariant())
            {
                var kind = char.IsDigit(c) ? '1' : c == '.' && before == '1' ? '1' : char.IsLetter(c) || char.GetUnicodeCategory(c) is UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark ? 'a' : ' ';
                if (kind != before) text.Append(' ');
                if (kind != ' ') text.Append(c);
                before = kind;
            }
            return text.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(w => Units.GetValueOrDefault(w, w.Trim('.'))).Where(w => w.Length > 0).ToHashSet();
        }

        // 1 = the same words, 0 = none in common. Another size (100 g, 500 g) is another product.
        public static double Score(HashSet<string> a, HashSet<string> b)
        {
            if (a.Count == 0 || b.Count == 0) return 0;
            var score = 2.0 * a.Count(b.Contains) / (a.Count + b.Count);
            var (sizeA, sizeB) = (a.Where(w => char.IsDigit(w[0])).ToHashSet(), b.Where(w => char.IsDigit(w[0])).ToHashSet());
            return sizeA.Count > 0 && sizeB.Count > 0 && !sizeA.SetEquals(sizeB) ? score * 0.5 : score;
        }
    }

    public static class RetailBillPhotoEndpoints
    {
        public const int MaxPhotos = 4;
        public const int MaxPhotoBytes = 5 * 1024 * 1024;
        public const int PerDay = 30;
        private const int NamesLength = 1000;
        private static readonly string[] Keepers = { "admin", "manager" };

        public static IServiceCollection AddRetailBillPhoto(this IServiceCollection services)
        {
            services.AddMemoryCache();
            services.AddHttpClient<IBillPhotoReader, GeminiBillPhotoReader>(c => c.Timeout = TimeSpan.FromSeconds(90));
            return services;
        }

        internal const string NothingFound = "No products were found on these photos. Take the photo straight from above, in good light, with the whole bill in it.";

        // 1 to 4 photos from a form, or what is wrong with them. Also for the offline app (OfflineBillPhoto.cs).
        internal static async Task<(List<PhotoFile>? Photos, string? Wrong)> ReadPhotosAsync(HttpRequest request, CancellationToken ct)
        {
            if (!request.HasFormContentType) return (null, "Send the photos of the bill as a form upload.");
            var files = (await request.ReadFormAsync(ct)).Files;
            if (files.Count is 0 or > MaxPhotos) return (null, $"Choose 1 to {MaxPhotos} photos of one bill.");
            var photos = new List<PhotoFile>();
            foreach (var file in files)
            {
                if (file.Length is 0 or > MaxPhotoBytes) return (null, "Each photo must be at most 5 MB.");
                using var buffer = new MemoryStream();
                await file.CopyToAsync(buffer, ct);
                if (PhotoFile.TypeOf(buffer.ToArray()) is not { } type) return (null, "Use JPG, PNG or WebP photos.");
                photos.Add(new PhotoFile(buffer.ToArray(), type));
            }
            return (photos, null);
        }

        internal static IResult Problem(string message, int status = 400) => Results.Json(new { message }, statusCode: status);

        private sealed record Known(int Id, string Name, HashSet<string>[] Words);

        // The shop's product for each line: by barcode, by a name picked on an earlier bill, or by nearly the same words.
        public static async Task<List<BillPhotoLineDto>> MatchAsync(AppDbContext db, IReadOnlyList<BillPhotoLine> lines)
        {
            var codes = lines.Where(l => l.Barcode != null).Select(l => l.Barcode!).Distinct().ToList();
            var byCode = await db.RetailBarcodes.AsNoTracking().Where(b => codes.Contains(b.Code)).Select(b => new { b.Code, b.RetailProductId }).ToListAsync();
            var known = (await db.RetailProducts.AsNoTracking().Where(p => p.IsActive).Select(p => new { p.Id, p.Name, p.LocalName, p.BillNames }).ToListAsync())
                .Select(p => new Known(p.Id, p.Name, new[] { p.Name, p.LocalName }.Concat((p.BillNames ?? "").Split('\n')).Select(BillNameMatch.Words).Where(w => w.Count > 0).ToArray())).ToList();

            var found = lines.Select(line =>
            {
                var words = BillNameMatch.Words(line.Name);
                var near = known.Select(k => (Product: k, Score: k.Words.Select(w => BillNameMatch.Score(words, w)).DefaultIfEmpty(0).Max())).Where(x => x.Score >= BillNameMatch.Near)
                    .OrderByDescending(x => x.Score).ThenBy(x => x.Product.Name, StringComparer.Ordinal).Take(5).ToList();
                var code = byCode.FirstOrDefault(b => b.Code == line.Barcode)?.RetailProductId;
                // Two products that fit equally well: a person picks.
                var sure = code ?? (near.Count > 0 && near[0].Score >= BillNameMatch.Sure && (near.Count == 1 || near[0].Score - near[1].Score > 0.05) ? near[0].Product.Id : null);
                return (Line: line, Sure: sure, Near: near);
            }).ToList();

            var ids = found.Where(f => f.Sure != null).Select(f => f.Sure!.Value).Distinct().ToList();
            var products = await db.RetailProducts.AsNoTracking().Include(p => p.Barcodes).Where(p => ids.Contains(p.Id) && p.IsActive).ToDictionaryAsync(p => p.Id);
            return found.Select(f => new BillPhotoLineDto(f.Line.Name, f.Line.Quantity, f.Line.Rate, f.Line.Mrp, f.Line.GstRate, f.Line.BatchNo, f.Line.ExpiryDate,
                f.Sure is { } id && products.TryGetValue(id, out var product) ? RetailProductEndpoints.ToDto(product, true) : null,
                f.Near.Select(n => new BillPhotoChoiceDto(n.Product.Id, n.Product.Name)).ToList())).ToList();
        }

        public static IEndpointRouteBuilder MapRetailBillPhotoEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/purchases/photo").WithTags("Retail").RequireCapability(Capabilities.Retail).RequireAuthorization(p => p.RequireRole(Keepers));

            group.MapPost("", async (HttpRequest request, AppDbContext db, IBillPhotoReader reader, IMemoryCache cache, CancellationToken ct) =>
            {
                var (photos, wrong) = await ReadPhotosAsync(request, ct);
                if (photos == null) return Problem(wrong!);

                var key = $"bill-photos:{db.CurrentTenantId}:{DateTime.UtcNow:yyyyMMdd}";
                var used = cache.TryGetValue(key, out int count) ? count : 0;
                if (used >= PerDay) return Problem($"You can read {PerDay} bills a day from photos. Try again tomorrow, or type the bill.", StatusCodes.Status429TooManyRequests);
                cache.Set(key, used + 1, TimeSpan.FromDays(1));
                BillPhoto bill;
                try { bill = await reader.ReadAsync(photos, ct); }
                catch (PhotoReadException e)
                {
                    if (e.NotSetUp) cache.Set(key, used, TimeSpan.FromDays(1));
                    return Problem(e.Message, e.NotSetUp ? StatusCodes.Status503ServiceUnavailable : StatusCodes.Status502BadGateway);
                }
                if (bill.Lines.Count == 0) return Problem(NothingFound, StatusCodes.Status422UnprocessableEntity);
                return Results.Ok(new BillPhotoDto(bill.Supplier, bill.Gstin, bill.BillNo, bill.BillDate, bill.Total, await MatchAsync(db, bill.Lines), PerDay - used - 1));
            }).DisableAntiforgery().WithName("ReadSupplierBillPhoto").WithSummary("Read a supplier's bill from 1 to 4 photos and find the shop's products (nothing is saved)");

            // The names the owner picked a product for are known on the next bill.
            group.MapPost("/names", async (BillNamesRequest req, AppDbContext db) =>
            {
                var picked = (req.Names ?? new()).Where(n => !string.IsNullOrWhiteSpace(n.Name) && n.Name.Length <= 200).Take(200).ToList();
                var ids = picked.Select(n => n.ProductId).Distinct().ToList();
                var products = await db.RetailProducts.Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
                foreach (var pick in picked)
                {
                    if (!products.TryGetValue(pick.ProductId, out var product)) continue;
                    var name = string.Join(' ', pick.Name!.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
                    var all = (product.BillNames ?? "").Split('\n', StringSplitOptions.RemoveEmptyEntries).Where(n => !n.Equals(name, StringComparison.OrdinalIgnoreCase)).Prepend(name).ToList();
                    while (all.Sum(n => n.Length + 1) > NamesLength) all.RemoveAt(all.Count - 1);
                    product.BillNames = string.Join('\n', all);
                }
                await db.SaveChangesAsync();
                return Results.NoContent();
            }).WithName("RememberBillNames").WithSummary("Remember which product a name on a supplier's bill is");

            app.MapOfflineBillPhoto();

            return app;
        }
    }
}
