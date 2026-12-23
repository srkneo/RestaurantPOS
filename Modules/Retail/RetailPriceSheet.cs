using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public record RetailPriceSheetRequest(string? Csv);

    public record RetailPriceSheetResult(int Updated, int OnSale);

    // One row of an uploaded price sheet, read and checked; and a row that is wrong, with its row number as Excel shows it.
    public record RetailPriceSheetRow(int Line, int Id, decimal Mrp, decimal SellingPrice, decimal? CostPrice, bool OnSale);

    public record RetailPriceSheetError(int Line, string Message)
    {
        public override string ToString() => $"Row {Line}: {Message}";
    }

    // P6-06a (Mahesh, 15 Dec 2026): the price sheet. The owner or manager downloads the products as a CSV file that opens in
    // Excel, fills MRP, selling price, cost price and On sale (yes or no), and uploads it back. Every row is checked first;
    // one bad row changes nothing and the answer lists the bad rows (at most MaxErrors). Only those four columns are read back:
    // names, units and GST stay as they are.
    public static class RetailPriceSheet
    {
        private static readonly string[] Keepers = { "admin", "manager" };
        public const int MaxRows = 3000;
        public const int MaxErrors = 20;
        public const string Header = "Id,Name,Local name,Category,Unit,GST %,MRP,Selling price,Cost price,On sale";
        private static readonly string[] Needed = { "id", "mrp", "selling price", "on sale" };

        private static string Money(decimal value) => value.ToString("0.00", CultureInfo.InvariantCulture);

        public static string Field(string? value)
        {
            var text = value ?? string.Empty;
            return text.IndexOfAny(new[] { ',', '"', '\n', '\r' }) >= 0 ? "\"" + text.Replace("\"", "\"\"") + "\"" : text;
        }

        public static string Write(IEnumerable<RetailProduct> products)
        {
            var csv = new StringBuilder(Header).Append('\n');
            foreach (var p in products)
            {
                csv.Append(p.Id.ToString(CultureInfo.InvariantCulture)).Append(',').Append(Field(p.Name)).Append(',').Append(Field(p.LocalName))
                    .Append(',').Append(Field(p.Category)).Append(',').Append(p.Unit).Append(',').Append(p.GstRate.ToString("0.##", CultureInfo.InvariantCulture))
                    .Append(',').Append(Money(p.Mrp)).Append(',').Append(Money(p.SellingPrice)).Append(',')
                    .Append(p.CostPrice is { } cost ? Money(cost) : string.Empty).Append(',').Append(p.IsActive ? "yes" : "no").Append('\n');
            }
            return csv.ToString();
        }

        // Splits CSV text into rows of fields: quotes, doubled quotes, CRLF or LF. Excel set to some regions saves with ';',
        // so a header with ';' and no ',' is read with ';'.
        public static List<List<string>> Parse(string text)
        {
            var clean = text.TrimStart('﻿');
            var firstLine = clean.Split('\n')[0];
            var separator = firstLine.Contains(';') && !firstLine.Contains(',') ? ';' : ',';
            var rows = new List<List<string>>();
            var row = new List<string>();
            var field = new StringBuilder();
            var quoted = false;
            for (var i = 0; i < clean.Length; i++)
            {
                var c = clean[i];
                if (quoted)
                {
                    if (c == '"' && i + 1 < clean.Length && clean[i + 1] == '"') { field.Append('"'); i++; }
                    else if (c == '"') quoted = false;
                    else field.Append(c);
                }
                else if (c == '"') quoted = true;
                else if (c == separator) { row.Add(field.ToString()); field.Clear(); }
                else if (c == '\r') { }
                else if (c == '\n') { row.Add(field.ToString()); field.Clear(); rows.Add(row); row = new List<string>(); }
                else field.Append(c);
            }
            if (field.Length > 0 || row.Count > 0) { row.Add(field.ToString()); rows.Add(row); }
            return rows.Where(r => r.Any(f => f.Trim().Length > 0)).ToList();
        }

        // A money cell as Excel may save it: "₹1,450.00", " 28 " or "28.5". Null when empty; false when not a number.
        public static bool TryMoney(string cell, out decimal? value)
        {
            value = null;
            var text = cell.Replace("₹", string.Empty).Replace("Rs.", string.Empty).Replace(",", string.Empty).Trim();
            if (text.Length == 0) return true;
            if (!decimal.TryParse(text, NumberStyles.AllowDecimalPoint | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var number)) return false;
            value = number;
            return true;
        }

        public static bool? YesNo(string cell) => cell.Trim().ToLowerInvariant() switch
        {
            "yes" or "y" or "true" or "1" => true,
            "no" or "n" or "false" or "0" => false,
            _ => null,
        };

        // Reads and checks the sheet. Row numbers are as Excel shows them (the header is row 1). Ids are checked against the
        // store's products by the caller.
        public static (List<RetailPriceSheetRow> Rows, List<RetailPriceSheetError> Errors, string? Problem) Read(string? text)
        {
            var rows = new List<RetailPriceSheetRow>();
            var errors = new List<RetailPriceSheetError>();
            if (string.IsNullOrWhiteSpace(text)) return (rows, errors, "The file is empty. Download the price sheet, fill it in Excel and upload it again.");
            var table = Parse(text);
            var header = table[0].Select(h => h.Trim().ToLowerInvariant()).ToList();
            if (Needed.Any(n => !header.Contains(n)))
                return (rows, errors, "The first row must have the columns Id, MRP, Selling price and On sale, as in the downloaded sheet.");
            if (table.Count - 1 > MaxRows) return (rows, errors, $"Upload at most {MaxRows} rows at a time.");
            if (table.Count == 1) return (rows, errors, "The sheet has no products. Fill the rows under the first row.");
            int Col(string name) => header.IndexOf(name);
            string Cell(List<string> r, int col) => col >= 0 && col < r.Count ? r[col] : string.Empty;
            var seen = new HashSet<int>();
            for (var i = 1; i < table.Count; i++)
            {
                var r = table[i];
                var line = i + 1;
                if (!int.TryParse(Cell(r, Col("id")).Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var id))
                {
                    errors.Add(new(line, "The Id must be the number from the downloaded sheet."));
                    continue;
                }
                if (!seen.Add(id))
                {
                    errors.Add(new(line, $"Product {id} is in the sheet twice."));
                    continue;
                }
                var problem = CheckRow(Cell(r, Col("mrp")), Cell(r, Col("selling price")), Cell(r, Col("cost price")), Cell(r, Col("on sale")),
                    out var mrp, out var price, out var cost, out var onSale);
                if (problem != null) errors.Add(new(line, problem));
                else rows.Add(new RetailPriceSheetRow(line, id, mrp, price, cost, onSale));
            }
            return (rows, errors, null);
        }

        public static string? CheckRow(string mrpCell, string priceCell, string costCell, string onSaleCell,
            out decimal mrp, out decimal price, out decimal? cost, out bool onSale)
        {
            mrp = 0;
            price = 0;
            cost = null;
            onSale = false;
            if (!TryMoney(mrpCell, out var m) || m is not { } mrpValue || mrpValue <= 0) return "Enter the MRP (more than 0).";
            if (mrpValue > 1_000_000m) return "The MRP can be at most ₹10,00,000.";
            if (!TryMoney(priceCell, out var p) || p is not { } priceValue || priceValue <= 0) return "Enter the selling price (more than 0).";
            if (!TryMoney(costCell, out var c)) return "The cost price must be a number, or empty.";
            if (c is < 0) return "The cost price cannot be below 0.";
            if (YesNo(onSaleCell) is not { } sale) return "On sale must be yes or no.";
            mrp = RetailPricing.Money(mrpValue);
            price = RetailPricing.Money(priceValue);
            if (price > mrp) return "The selling price cannot be more than the MRP.";
            cost = c is { } costValue ? RetailPricing.Money(costValue) : null;
            onSale = sale;
            return null;
        }

        public static IEndpointRouteBuilder MapRetailPriceSheetEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/products").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Keepers));

            // waiting=true: only the products not on sale yet (for example the starter products just added).
            group.MapGet("/price-sheet.csv", async (bool? waiting, AppDbContext db) =>
            {
                var query = db.RetailProducts.AsNoTracking();
                if (waiting == true) query = query.Where(p => !p.IsActive);
                var products = await query.OrderBy(p => p.Category).ThenBy(p => p.Name).ThenBy(p => p.Id).ToListAsync();
                // The byte order mark makes Excel read Gujarati names correctly.
                var bytes = Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(Write(products))).ToArray();
                return Results.File(bytes, "text/csv", waiting == true ? "grocery-prices-to-check.csv" : "grocery-price-sheet.csv");
            }).WithName("DownloadRetailPriceSheet").WithSummary("The products as a CSV price sheet for Excel");

            group.MapPost("/price-sheet", async (RetailPriceSheetRequest? req, AppDbContext db) =>
            {
                var (rows, errors, problem) = Read(req?.Csv);
                if (problem != null) return Results.BadRequest(new { message = problem });
                var ids = rows.Select(r => r.Id).ToList();
                var products = await db.RetailProducts.Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
                foreach (var row in rows.Where(r => !products.ContainsKey(r.Id)))
                    errors.Add(new(row.Line, $"No product of this store has Id {row.Id}."));
                if (errors.Count > 0)
                {
                    var sorted = errors.OrderBy(e => e.Line).Take(MaxErrors).Select(e => e.ToString()).ToList();
                    return Results.BadRequest(new { message = "Nothing was changed. Fix these rows and upload the sheet again.", rows = sorted, more = Math.Max(0, errors.Count - MaxErrors) });
                }
                var updated = 0;
                foreach (var row in rows)
                {
                    var p = products[row.Id];
                    if (p.Mrp == row.Mrp && p.SellingPrice == row.SellingPrice && p.CostPrice == row.CostPrice && p.IsActive == row.OnSale) continue;
                    p.Mrp = row.Mrp;
                    p.SellingPrice = row.SellingPrice;
                    p.CostPrice = row.CostPrice;
                    p.IsActive = row.OnSale;
                    p.UpdatedAt = DateTime.UtcNow;
                    updated++;
                }
                await db.SaveChangesAsync();
                return Results.Ok(new RetailPriceSheetResult(updated, rows.Count(r => r.OnSale)));
            }).WithName("UploadRetailPriceSheet").WithSummary("Change MRP, selling price, cost price and On sale from a filled price sheet");

            return app;
        }
    }
}
