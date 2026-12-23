using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    // One new product read from a file, with its row number as Excel shows it.
    public sealed record RetailImportRow(int Line, string Name, string? LocalName, string? ShortCode, string? Category, string? Brand, string Unit, string? Hsn,
        decimal GstRate, decimal Mrp, decimal SellingPrice, decimal? CostPrice, decimal? Stock, bool OnSale, List<string> Barcodes);

    // Saved: false for the check, true when the products were added. Skipped: products the shop already has.
    public sealed record RetailImportResult(bool Saved, int New, int Skipped, int WithStock, IReadOnlyList<string> Columns, IReadOnlyList<string> Ignored, IReadOnlyList<string> Sample);

    // IMP1 (Mahesh, 22 Dec 2026): the shop's own product list from Excel or CSV, for example saved from the software it used
    // before. Headings are found by name in any order ("Item name", "MRP", "Sale rate", "Qty"). The file is checked first; one bad
    // row adds nothing and the answer names the rows. A product the shop already has (the same barcode, short code or name) is
    // skipped, never changed: prices of those are changed with the price sheet (RetailPriceSheet).
    public static class RetailProductImport
    {
        public const int MaxRows = 5000;
        public const int MaxErrors = 20;
        public const string OpeningNote = "Opening stock (product import)";
        private static readonly string[] Keepers = { "admin", "manager" };

        // Field, the heading of the template, and other headings that mean the same. Compared without spaces, dots and case.
        private static readonly (string Field, string Heading, string[] Others)[] Headings =
        {
            ("name", "Name", new[] { "productname", "itemname", "product", "item", "description", "itemdescription", "particulars", "nameofitem" }),
            ("local", "Local name", new[] { "gujaratiname", "hindiname", "nameingujarati", "nameinhindi", "regionalname", "secondname" }),
            ("barcode", "Barcode", new[] { "barcodes", "barcodeno", "ean", "eancode", "ean13", "upc", "scancode" }),
            ("code", "Short code", new[] { "itemcode", "productcode", "code", "sku", "alias", "itemno" }),
            ("category", "Category", new[] { "group", "itemgroup", "department", "section", "productgroup", "categoryname" }),
            ("brand", "Brand", new[] { "company", "manufacturer", "make", "mfg", "brandname" }),
            ("unit", "Unit", new[] { "uom", "units", "unitofmeasure", "per" }),
            ("hsn", "HSN", new[] { "hsncode", "hsnsac", "hsnsaccode", "hsnno" }),
            ("gst", "GST %", new[] { "gst%", "gst", "gstrate", "tax", "tax%", "taxrate", "gstper", "igst", "igst%", "gstslab" }),
            ("mrp", "MRP", new[] { "mrprate", "maximumretailprice", "mrp₹", "mrp(₹)", "mrprs" }),
            ("price", "Selling price", new[] { "saleprice", "salerate", "salesprice", "salesrate", "sellingrate", "rate", "price", "sp", "retailprice", "retailrate", "sellprice", "ourprice" }),
            ("cost", "Cost price", new[] { "cost", "purchaseprice", "purchaserate", "costrate", "buyingprice", "cp", "landingcost", "pprice" }),
            ("stock", "Stock", new[] { "qty", "quantity", "openingstock", "openingqty", "stockqty", "closingstock", "currentstock", "balance", "balanceqty", "onhand", "instock" }),
            ("sale", "On sale", new[] { "active", "isactive", "onsaleyesno" }),
        };

        private static readonly Dictionary<string, string> UnitWords = new(StringComparer.Ordinal)
        {
            ["piece"] = RetailRules.Piece, ["pieces"] = RetailRules.Piece, ["pc"] = RetailRules.Piece, ["pcs"] = RetailRules.Piece, ["nos"] = RetailRules.Piece, ["no"] = RetailRules.Piece,
            ["each"] = RetailRules.Piece, ["ea"] = RetailRules.Piece, ["unit"] = RetailRules.Piece, ["units"] = RetailRules.Piece, ["number"] = RetailRules.Piece, ["bottle"] = RetailRules.Piece, ["btl"] = RetailRules.Piece,
            ["pack"] = "pack", ["packs"] = "pack", ["packet"] = "pack", ["packets"] = "pack", ["pkt"] = "pack", ["pkts"] = "pack", ["pac"] = "pack", ["box"] = "pack", ["bag"] = "pack", ["pouch"] = "pack", ["set"] = "pack", ["dozen"] = "pack",
            ["kg"] = "kg", ["kgs"] = "kg", ["kilo"] = "kg", ["kilogram"] = "kg", ["kilograms"] = "kg",
            ["litre"] = "litre", ["litres"] = "litre", ["liter"] = "litre", ["liters"] = "litre", ["ltr"] = "litre", ["ltrs"] = "litre", ["lt"] = "litre", ["l"] = "litre",
        };

        private static string Key(string heading) => new(heading.Trim().ToLowerInvariant().Where(c => !char.IsWhiteSpace(c) && c is not ('.' or '_' or '-' or '/' or ':' or '*' or '\'')).ToArray());

        public static string Template()
        {
            var csv = new StringBuilder(string.Join(",", Headings.Select(h => h.Heading))).Append('\n');
            csv.Append("Parle-G Biscuit 100 g,પાર્લે-જી બિસ્કિટ 100 ગ્રામ,,,Biscuits,Parle,piece,1905,5,10,10,8.75,48,yes\n");
            csv.Append("Kolam rice loose,કોલમ ચોખા છૂટા,,101,Rice,,kg,1006,0,60,58,50,25,yes\n");
            return csv.ToString();
        }

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        // Reads and checks every row; nothing here looks at the database.
        public static (List<RetailImportRow> Rows, List<RetailPriceSheetError> Errors, List<string> Columns, List<string> Ignored, string? Problem) Read(List<List<string>> table)
        {
            var rows = new List<RetailImportRow>();
            var errors = new List<RetailPriceSheetError>();
            var columns = new List<string>();
            var ignored = new List<string>();
            (List<RetailImportRow>, List<RetailPriceSheetError>, List<string>, List<string>, string?) No(string problem) => (rows, errors, columns, ignored, problem);

            // Other software often puts the shop's name and a date above the headings: the first row with a name and an MRP or price heading counts.
            var at = -1;
            var map = new Dictionary<string, int>();
            for (var i = 0; i < Math.Min(table.Count, 15) && at < 0; i++)
            {
                map = MapOf(table[i]);
                if (map.ContainsKey("name") && (map.ContainsKey("mrp") || map.ContainsKey("price"))) at = i;
            }
            if (at < 0) return No("The file needs a row of headings with at least Name and MRP. Download the sample file to see them.");
            foreach (var h in Headings.Where(h => map.ContainsKey(h.Field))) columns.Add($"{h.Heading} ({table[at][map[h.Field]].Trim()})");
            ignored.AddRange(table[at].Where((h, n) => h.Trim().Length > 0 && !map.ContainsValue(n)).Select(h => h.Trim()).Take(20));
            var data = table.Skip(at + 1).Count(r => r.Any(c => !string.IsNullOrWhiteSpace(c)));
            if (data == 0) return No("There are no products under the headings.");
            if (data > MaxRows) return No($"Import at most {MaxRows} products at a time. Split the file and import it in parts.");

            var names = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var codes = new Dictionary<string, int>(StringComparer.Ordinal);
            var shortCodes = new Dictionary<string, int>(StringComparer.Ordinal);
            for (var i = at + 1; i < table.Count; i++)
            {
                var cells = table[i];
                if (cells.All(string.IsNullOrWhiteSpace)) continue;
                string Cell(string field) => map.TryGetValue(field, out var n) && n < cells.Count ? cells[n].Trim() : string.Empty;
                var line = i + 1;
                var (row, problem) = RowOf(line, Cell);
                if (problem == null && names.TryGetValue(row!.Name, out var same)) problem = $"{row.Name} is in the file twice (also in row {same}).";
                if (problem == null && row!.ShortCode != null && shortCodes.TryGetValue(row.ShortCode, out same)) problem = $"Short code {row.ShortCode} is in the file twice (also in row {same}).";
                if (problem == null)
                    foreach (var code in row!.Barcodes)
                        if (codes.TryGetValue(code, out same)) { problem = $"Barcode {code} is in the file twice (also in row {same})."; break; }
                if (problem != null) { errors.Add(new(line, problem)); continue; }
                names[row!.Name] = line;
                if (row.ShortCode != null) shortCodes[row.ShortCode] = line;
                foreach (var code in row.Barcodes) codes[code] = line;
                rows.Add(row);
            }
            return (rows, errors, columns, ignored, null);
        }

        private static Dictionary<string, int> MapOf(List<string> header)
        {
            var keys = header.Select(Key).ToList();
            var map = new Dictionary<string, int>();
            foreach (var h in Headings)
            {
                // The template's own word first, then the others in their order, so "Rate" is only the price when nothing better is there.
                foreach (var word in new[] { Key(h.Heading) }.Concat(h.Others.Select(Key)))
                {
                    var n = keys.IndexOf(word);
                    if (n < 0 || map.ContainsValue(n)) continue;
                    map[h.Field] = n;
                    break;
                }
            }
            return map;
        }

        private static (RetailImportRow? Row, string? Problem) RowOf(int line, Func<string, string> cell)
        {
            var name = cell("name");
            if (name.Length == 0) return (null, "Enter the product name.");
            if (!RetailPriceSheet.TryMoney(cell("mrp"), out var mrpCell)) return (null, "The MRP must be a number.");
            if (!RetailPriceSheet.TryMoney(cell("price"), out var priceCell)) return (null, "The selling price must be a number.");
            if (!RetailPriceSheet.TryMoney(cell("cost"), out var cost)) return (null, "The cost price must be a number, or empty.");
            // Many lists have only one price: it is the MRP and the selling price. 0 counts as empty.
            var mrp = mrpCell is > 0 ? mrpCell : priceCell;
            var price = priceCell is > 0 ? priceCell : mrpCell;
            if (mrp is not > 0 || price is not > 0) return (null, "Enter the MRP or the selling price (more than 0).");

            if (GstOf(cell("gst")) is not { } gst) return (null, $"The GST rate {cell("gst")} is not known. Use 0, 5, 12, 18, 28 or 40.");
            var unitCell = cell("unit").ToLowerInvariant().TrimEnd('.');
            var unit = unitCell.Length == 0 ? RetailRules.Piece : UnitWords.GetValueOrDefault(unitCell);
            if (unit == null) return (null, $"The unit {cell("unit")} is not known. Use piece, pack, kg or litre.");

            // Excel drops the 0 in front of a code like 0402.
            var hsn = new string(cell("hsn").Where(c => !char.IsWhiteSpace(c) && c != '.').ToArray());
            if (hsn.Length is 3 or 5 or 7 && hsn.All(char.IsAsciiDigit)) hsn = "0" + hsn;

            var barcodes = new List<string>();
            foreach (var part in cell("barcode").Split(new[] { ' ', ';', '|', ',', '/', '\n' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (part.Contains("E+", StringComparison.OrdinalIgnoreCase))
                    return (null, $"Excel has shortened the barcode to {part}. Save the file as an Excel workbook (.xlsx) and import that instead of the CSV.");
                var code = RetailRules.NormalizeCode(part);
                if (code.Length > 0 && !barcodes.Contains(code)) barcodes.Add(code);
            }
            if (!RetailPriceSheet.TryMoney(cell("stock"), out var stock)) return (null, "The stock must be a number, or empty.");
            // Other software shows stock below 0 when goods were sold before they were entered: it starts at 0 here.
            if (stock is <= 0) stock = null;
            var sale = cell("sale").Length == 0 ? true : RetailPriceSheet.YesNo(cell("sale"));
            if (sale == null) return (null, "On sale must be yes or no.");

            var shortCode = Clean(cell("code")) is { } s ? RetailRules.NormalizeCode(s) : null;
            var row = new RetailImportRow(line, name, Clean(cell("local")), shortCode, Clean(cell("category")), Clean(cell("brand")), unit, Clean(hsn), gst,
                RetailPricing.Money(mrp.Value), RetailPricing.Money(price.Value), cost is { } c ? RetailPricing.Money(c) : null, stock, sale.Value, barcodes);
            var problem = RetailRules.Check(row.Name, row.LocalName, row.ShortCode, row.Hsn, row.GstRate, row.Mrp, row.SellingPrice, row.CostPrice, row.Unit, row.Barcodes);
            if (problem == null && row.Category is { Length: > 60 }) problem = "The category can have at most 60 characters.";
            if (problem == null && row.Brand is { Length: > 100 }) problem = "The brand can have at most 100 characters.";
            if (problem == null && row.Stock is { } qty) problem = RetailStock.CheckQuantity(qty, row.Unit, allowZero: true) is { } wrong ? "Stock: " + wrong : null;
            return (row, problem);
        }

        // "18", "18%", "GST 18%" and Excel's percent cell 0.18 all mean 18. Empty means 0.
        private static decimal? GstOf(string cell)
        {
            var text = new string(cell.Where(c => char.IsAsciiDigit(c) || c == '.').ToArray());
            if (text.Length == 0) return cell.Length == 0 || cell.Any(char.IsLetter) ? 0m : null;
            if (!decimal.TryParse(text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var rate)) return null;
            if (RetailRules.GstRates.Contains(rate)) return rate;
            return RetailRules.GstRates.Contains(rate * 100m) ? rate * 100m : null;
        }

        // Which rows are new for this shop.
        private static async Task<List<RetailImportRow>> NewOnesAsync(AppDbContext db, List<RetailImportRow> rows, CancellationToken ct)
        {
            var known = await db.RetailProducts.AsNoTracking().Select(p => new { p.Name, p.ShortCode }).ToListAsync(ct);
            var names = known.Select(p => p.Name.Trim()).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var shortCodes = known.Where(p => p.ShortCode != null).Select(p => p.ShortCode!).ToHashSet(StringComparer.Ordinal);
            var codes = (await db.RetailBarcodes.AsNoTracking().Select(b => b.Code).ToListAsync(ct)).ToHashSet(StringComparer.Ordinal);
            return rows.Where(r => !names.Contains(r.Name) && (r.ShortCode == null || !shortCodes.Contains(r.ShortCode)) && !r.Barcodes.Any(codes.Contains)).ToList();
        }

        public static IEndpointRouteBuilder MapRetailProductImportEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/products/import").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Keepers));

            group.MapGet("/sample.csv", () => Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(Template())).ToArray(), "text/csv", "products-sample.csv"))
                .WithName("DownloadRetailImportSample").WithSummary("A sample file with the headings of the product import");

            // save=false only checks the file and says what would be added.
            // The form is read here, not bound: so a shop without grocery billing gets its 403 before anything looks at the file.
            group.MapPost("", async (HttpRequest request, bool? save, AppDbContext db, CancellationToken ct) =>
            {
                IResult Problem(string message) => Results.BadRequest(new { message });
                if (!request.HasFormContentType) return Problem("Choose an Excel or CSV file.");
                if ((await request.ReadFormAsync(ct)).Files.GetFile("file") is not { } file) return Problem("Choose an Excel or CSV file.");
                if (file.Length == 0) return Problem("The file is empty.");
                if (file.Length > RetailSheetReader.MaxFileBytes) return Problem("The file can be at most 5 MB.");
                using var copy = new MemoryStream();
                await file.CopyToAsync(copy, ct);
                List<List<string>> table;
                try { table = RetailSheetReader.Read(copy.ToArray(), MaxRows); }
                catch (RetailSheetReader.SheetException e) { return Problem(e.Message); }

                var (rows, errors, columns, ignored, problem) = Read(table);
                if (problem != null) return Problem(problem);
                if (errors.Count > 0)
                    return Results.BadRequest(new
                    {
                        message = "Nothing was added. Fix these rows and choose the file again.",
                        rows = errors.Take(MaxErrors).Select(e => e.ToString()).ToList(), more = Math.Max(0, errors.Count - MaxErrors)
                    });

                var fresh = await NewOnesAsync(db, rows, ct);
                if (save == true && fresh.Count > 0) await SaveAsync(db, fresh, ct);
                return Results.Ok(new RetailImportResult(save == true, fresh.Count, rows.Count - fresh.Count, fresh.Count(r => r.Stock != null), columns, ignored,
                    fresh.Take(5).Select(r => $"{r.Name}: MRP ₹{r.Mrp.ToString("0.##", CultureInfo.InvariantCulture)}, price ₹{r.SellingPrice.ToString("0.##", CultureInfo.InvariantCulture)}, GST {r.GstRate.ToString("0.##", CultureInfo.InvariantCulture)}%").ToList()));
            }).DisableAntiforgery().WithName("ImportRetailProducts").WithSummary("Check (save=false) or add (save=true) new products from an Excel or CSV file");
            return app;
        }

        // All or nothing, with the opening stock of this outlet.
        private static async Task SaveAsync(AppDbContext db, List<RetailImportRow> rows, CancellationToken ct)
        {
            await using var tx = db.Database.IsRelational() ? await db.Database.BeginTransactionAsync(ct) : null;
            var added = rows.Select(r => (Row: r, Product: new RetailProduct
            {
                Name = r.Name, LocalName = r.LocalName, ShortCode = r.ShortCode, Category = r.Category, Brand = r.Brand, Unit = r.Unit, Hsn = r.Hsn, GstRate = r.GstRate,
                Mrp = r.Mrp, SellingPrice = r.SellingPrice, CostPrice = r.CostPrice, IsActive = r.OnSale, UpdatedAt = DateTime.UtcNow,
                Barcodes = r.Barcodes.Select(code => new RetailBarcode { Code = code }).ToList()
            })).ToList();
            db.RetailProducts.AddRange(added.Select(a => a.Product));
            await db.SaveChangesAsync(ct);
            db.RetailStockMoves.AddRange(added.Where(a => a.Row.Stock != null)
                .Select(a => new RetailStockMove { RetailProductId = a.Product.Id, Kind = RetailStockMove.Count, Quantity = a.Row.Stock!.Value, Note = OpeningNote }));
            await db.SaveChangesAsync(ct);
            if (tx != null) await tx.CommitAsync(ct);
        }
    }
}
