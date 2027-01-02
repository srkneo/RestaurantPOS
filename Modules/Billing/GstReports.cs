using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Billing
{
    public record GstB2bBillRow(string InvoiceNumber, DateOnly Date, string BuyerGstin, string? BuyerName,
        decimal TaxableValue, decimal Cgst, decimal Sgst, decimal Total, IReadOnlyList<decimal> Rates);
    public record GstCreditNoteRow(string Number, DateOnly Date, string BillNumber, string? BuyerGstin, string Reason,
        decimal TaxableValue, decimal Cgst, decimal Sgst, decimal Total);
    public record GstDocumentRange(string Kind, string? First, string? Last, int Issued, int Cancelled);
    public record GstReportDto(DateOnly From, DateOnly To, string? Gstin,
        int GstBillCount, decimal TaxableValue, decimal Cgst, decimal Sgst, decimal Total,
        IReadOnlyList<TaxSummaryRow> ByRate, IReadOnlyList<TaxSummaryRow> B2cByRate, IReadOnlyList<GstB2bBillRow> B2b,
        IReadOnlyList<GstCreditNoteRow> CreditNotes, decimal CreditTaxableValue, decimal CreditCgst, decimal CreditSgst,
        decimal NetTaxableValue, decimal NetCgst, decimal NetSgst,
        int OutsideGstBillCount, decimal OutsideGstTotal, int CompositionBillCount, decimal CompositionTotal,
        IReadOnlyList<GstDocumentRange> Documents);

    // GST1b1: GST report of a period and the GSTR-1 export of a month. Read-only: nothing here changes a bill.
    // GST bills = tax mode Regular, not void. B2B = a customer GSTIN is on the bill. Credit notes count in the period they
    // are issued; a credit note cancels its whole bill, so its split by rate is the bill's. Place of supply is always the
    // restaurant's state (first 2 digits of its GSTIN): dine-in and takeaway are intra-state, CGST + SGST.
    public static class GstReports
    {
        public const string Sac = "996331";
        public const string MonthMessage = "Use month=YYYY-MM.";
        public const string NoGstinMessage = "Add your GSTIN in Store first: GSTR-1 is filed for a GSTIN.";
        private static readonly string[] Managers = { "manager", "admin" };

        public static WebApplication MapGstReportEndpoints(this WebApplication app)
        {
            app.MapGet("/api/reports/gst", async (string? from, string? to, AppDbContext db, BillService bills) =>
            {
                var range = await SalesReports.Range(from, to, bills);
                if (range.Error != null) return Results.BadRequest(new { message = range.Error });
                return Results.Ok(await Build(db, range.From, range.To));
            })
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithTags("Reports")
                .WithName("GetGstReport").WithSummary("GST of a range of business days: by rate, B2B and B2C, credit notes, outside GST, invoice series");

            app.MapGet("/api/reports/gstr1.json", async (string? month, AppDbContext db) =>
            {
                if (!TryMonth(month, out var start, out var end)) return Results.BadRequest(new { message = MonthMessage });
                var gstin = await OwnGstin(db);
                if (string.IsNullOrWhiteSpace(gstin)) return Results.BadRequest(new { message = NoGstinMessage });
                var bytes = JsonSerializer.SerializeToUtf8Bytes(await Gstr1(db, gstin, start, end));
                return Results.File(bytes, "application/json", $"gstr1-{start.ToString("yyyy-MM", CultureInfo.InvariantCulture)}.json");
            })
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithTags("Reports")
                .WithName("GetGstr1Json").WithSummary("GSTR-1 of a month as JSON for the GST offline tool: b2b, b2cs, cdnr, hsn, nil, doc_issue");

            app.MapGet("/api/reports/gstr1.csv", async (string? month, AppDbContext db) =>
            {
                if (!TryMonth(month, out var start, out var end)) return Results.BadRequest(new { message = MonthMessage });
                var bytes = Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(await Gstr1Csv(db, start, end))).ToArray();
                return Results.File(bytes, "text/csv", $"gstr1-{start.ToString("yyyy-MM", CultureInfo.InvariantCulture)}.csv");
            })
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithTags("Reports")
                .WithName("GetGstr1Csv").WithSummary("GSTR-1 of a month as CSV for the accountant: B2B bills, B2C by rate, credit notes, outside GST, net");

            return app;
        }

        // month as yyyy-MM: the first to the last day of that month.
        internal static bool TryMonth(string? month, out DateOnly start, out DateOnly end)
        {
            start = default;
            end = default;
            if (month is not { Length: 7 } || month[4] != '-') return false;
            if (!DateOnly.TryParseExact(month + "-01", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out start)) return false;
            end = start.AddMonths(1).AddDays(-1);
            return true;
        }

        private static Task<string?> OwnGstin(AppDbContext db) =>
            db.Outlets.AsNoTracking().Where(o => o.Id == db.CurrentOutletId).Select(o => o.Gstin).FirstOrDefaultAsync();

        private sealed record GstPeriodData(List<Bill> Bills, List<CreditNote> Notes, Dictionary<int, Bill> NoteBills)
        {
            public List<Bill> GstBills => Bills.Where(b => b.Status != BillStatus.Void && b.TaxMode == TaxMode.Regular).ToList();
            public List<CreditNote> GstNotes => Notes.Where(c => NoteBills.TryGetValue(c.BillId, out var bill) && bill.TaxMode == TaxMode.Regular).ToList();
            public decimal OutsideGstTotal => Bills.Where(b => b.Status != BillStatus.Void && b.OutsideGst).Sum(b => b.Total);
        }

        private static async Task<GstPeriodData> Load(AppDbContext db, DateOnly from, DateOnly to)
        {
            var bills = await db.Bills.Include(b => b.Lines).AsNoTracking()
                .Where(b => b.OutletId == db.CurrentOutletId && b.BusinessDate >= from && b.BusinessDate <= to)
                .OrderBy(b => b.FinancialYear).ThenBy(b => b.Sequence).ToListAsync();
            var notes = await db.CreditNotes.AsNoTracking()
                .Where(c => c.OutletId == db.CurrentOutletId && c.BusinessDate >= from && c.BusinessDate <= to)
                .OrderBy(c => c.FinancialYear).ThenBy(c => c.Sequence).ToListAsync();
            var noteBillIds = notes.Select(c => c.BillId).Distinct().ToList();
            var noteBills = await db.Bills.Include(b => b.Lines).AsNoTracking()
                .Where(b => b.OutletId == db.CurrentOutletId && noteBillIds.Contains(b.Id)).ToDictionaryAsync(b => b.Id);
            return new GstPeriodData(bills, notes, noteBills);
        }

        private static bool IsB2b(Bill bill) => !string.IsNullOrWhiteSpace(bill.BuyerGstin);

        public static async Task<GstReportDto> Build(AppDbContext db, DateOnly from, DateOnly to)
        {
            var data = await Load(db, from, to);
            var gst = data.GstBills;
            var notes = data.GstNotes;
            var live = data.Bills.Where(b => b.Status != BillStatus.Void).ToList();
            var outside = live.Where(b => b.OutsideGst).ToList();
            var composition = live.Where(b => b.TaxMode == TaxMode.Composition).ToList();

            var b2b = gst.Where(IsB2b)
                .Select(b => new GstB2bBillRow(b.InvoiceNumber, b.BusinessDate, b.BuyerGstin!, b.CustomerName, b.TaxableValue, b.Cgst, b.Sgst, b.Total,
                    b.Lines.Select(l => l.TaxRate).Distinct().OrderBy(rate => rate).ToList()))
                .ToList();
            var noteRows = notes.Select(c =>
            {
                var bill = data.NoteBills[c.BillId];
                return new GstCreditNoteRow(c.Number, c.BusinessDate, bill.InvoiceNumber, bill.BuyerGstin, c.Reason, c.TaxableValue, c.Cgst, c.Sgst, c.Total);
            }).ToList();

            var documents = new List<GstDocumentRange>();
            if (data.Bills.Count > 0)
                documents.Add(new GstDocumentRange("Invoices", data.Bills[0].InvoiceNumber, data.Bills[^1].InvoiceNumber,
                    data.Bills.Count, data.Bills.Count(b => b.Status == BillStatus.Void)));
            if (data.Notes.Count > 0)
                documents.Add(new GstDocumentRange("Credit notes", data.Notes[0].Number, data.Notes[^1].Number, data.Notes.Count, 0));

            var taxable = gst.Sum(b => b.TaxableValue);
            var cgst = gst.Sum(b => b.Cgst);
            var sgst = gst.Sum(b => b.Sgst);
            var creditTaxable = notes.Sum(c => c.TaxableValue);
            var creditCgst = notes.Sum(c => c.Cgst);
            var creditSgst = notes.Sum(c => c.Sgst);
            return new GstReportDto(from, to, await OwnGstin(db),
                gst.Count, taxable, cgst, sgst, gst.Sum(b => b.Total),
                BillCalculator.TaxSummary(gst.SelectMany(b => b.Lines)),
                BillCalculator.TaxSummary(gst.Where(b => !IsB2b(b)).SelectMany(b => b.Lines)),
                b2b, noteRows, creditTaxable, creditCgst, creditSgst,
                taxable - creditTaxable, cgst - creditCgst, sgst - creditSgst,
                outside.Count, outside.Sum(b => b.Total), composition.Count, composition.Sum(b => b.Total),
                documents);
        }

        // Sales minus credit notes, per rate (rates that only have credit notes come out negative).
        private static List<TaxSummaryRow> Net(IReadOnlyList<TaxSummaryRow> sales, IReadOnlyList<TaxSummaryRow> credits) =>
            sales.Select(r => r.TaxRate).Concat(credits.Select(r => r.TaxRate)).Distinct().OrderBy(rate => rate)
                .Select(rate =>
                {
                    var sold = sales.FirstOrDefault(r => r.TaxRate == rate) ?? new TaxSummaryRow(rate, 0m, 0m, 0m);
                    var credited = credits.FirstOrDefault(r => r.TaxRate == rate) ?? new TaxSummaryRow(rate, 0m, 0m, 0m);
                    return new TaxSummaryRow(rate, sold.TaxableValue - credited.TaxableValue, sold.Cgst - credited.Cgst, sold.Sgst - credited.Sgst);
                })
                .ToList();

        private static string Day(DateOnly date) => date.ToString("dd-MM-yyyy", CultureInfo.InvariantCulture);

        private static object Items(IEnumerable<BillLine> lines) => BillCalculator.TaxSummary(lines)
            .Select((r, i) => new { num = i + 1, itm_det = new { txval = r.TaxableValue, rt = r.TaxRate, camt = r.Cgst, samt = r.Sgst, csamt = 0m } })
            .ToList();

        // GSTR-1 in the layout of the GST offline tool's JSON (b2b, b2cs, cdnr, hsn, nil, doc_issue). B2C credit notes
        // reduce b2cs; credit notes of B2B bills go to cdnr. The accountant checks the file before filing.
        public static async Task<Dictionary<string, object>> Gstr1(AppDbContext db, string gstin, DateOnly from, DateOnly to)
        {
            var data = await Load(db, from, to);
            var pos = gstin[..2];
            var gst = data.GstBills;
            var notes = data.GstNotes;
            var b2bNotes = notes.Where(c => IsB2b(data.NoteBills[c.BillId])).ToList();
            var b2cNotes = notes.Where(c => !IsB2b(data.NoteBills[c.BillId])).ToList();

            var b2b = gst.Where(IsB2b).GroupBy(b => b.BuyerGstin!).OrderBy(g => g.Key, StringComparer.Ordinal)
                .Select(g => new
                {
                    ctin = g.Key,
                    inv = g.Select(b => new { inum = b.InvoiceNumber, idt = Day(b.BusinessDate), val = b.Total, pos, rchrg = "N", inv_typ = "R", itms = Items(b.Lines) }).ToList(),
                })
                .ToList();
            var cdnr = b2bNotes.GroupBy(c => data.NoteBills[c.BillId].BuyerGstin!).OrderBy(g => g.Key, StringComparer.Ordinal)
                .Select(g => new
                {
                    ctin = g.Key,
                    nt = g.Select(c => new { ntty = "C", nt_num = c.Number, nt_dt = Day(c.BusinessDate), val = c.Total, pos, rchrg = "N", inv_typ = "R", itms = Items(data.NoteBills[c.BillId].Lines) }).ToList(),
                })
                .ToList();
            var b2cs = Net(BillCalculator.TaxSummary(gst.Where(b => !IsB2b(b)).SelectMany(b => b.Lines)),
                    BillCalculator.TaxSummary(b2cNotes.SelectMany(c => data.NoteBills[c.BillId].Lines)))
                .Select(r => new { sply_ty = "INTRA", pos, typ = "OE", rt = r.TaxRate, txval = r.TaxableValue, camt = r.Cgst, samt = r.Sgst, csamt = 0m })
                .ToList();
            // GSTHSN1: since the return of May 2025 table 12 stands in two lists, customers with a GSTIN and all others. The portal refuses one list.
            object HsnRows(IEnumerable<Bill> sold, IEnumerable<CreditNote> back) =>
                Net(BillCalculator.TaxSummary(sold.SelectMany(b => b.Lines)), BillCalculator.TaxSummary(back.SelectMany(c => data.NoteBills[c.BillId].Lines)))
                    .Select((r, i) => new
                    {
                        num = i + 1, hsn_sc = Sac, desc = "Restaurant service", uqc = "NA", qty = 0, rt = r.TaxRate,
                        txval = r.TaxableValue, iamt = 0m, camt = r.Cgst, samt = r.Sgst, csamt = 0m,
                    }).ToList();
            var hsn = new { hsn_b2b = HsnRows(gst.Where(IsB2b), b2bNotes), hsn_b2c = HsnRows(gst.Where(b => !IsB2b(b)), b2cNotes) };
            var nil = new { inv = new[] { new { sply_ty = "INTRAB2C", expt_amt = 0m, nil_amt = 0m, ngsup_amt = data.OutsideGstTotal } } };

            var docDet = new List<object>();
            if (data.Bills.Count > 0)
            {
                var cancelled = data.Bills.Count(b => b.Status == BillStatus.Void);
                docDet.Add(new { doc_num = 1, docs = new[] { new { num = 1, @from = data.Bills[0].InvoiceNumber, to = data.Bills[^1].InvoiceNumber, totnum = data.Bills.Count, cancel = cancelled, net_issue = data.Bills.Count - cancelled } } });
            }
            if (data.Notes.Count > 0)
                docDet.Add(new { doc_num = 5, docs = new[] { new { num = 1, @from = data.Notes[0].Number, to = data.Notes[^1].Number, totnum = data.Notes.Count, cancel = 0, net_issue = data.Notes.Count } } });

            return new Dictionary<string, object>
            {
                ["gstin"] = gstin,
                ["fp"] = from.ToString("MMyyyy", CultureInfo.InvariantCulture),
                ["b2b"] = b2b,
                ["b2cs"] = b2cs,
                ["cdnr"] = cdnr,
                ["hsn"] = hsn,
                ["nil"] = nil,
                ["doc_issue"] = new { doc_det = docDet },
            };
        }

        // One row per B2B bill, B2C rate, credit note (negative) and the outside-GST total, then the net line; opens in Excel.
        public static async Task<string> Gstr1Csv(AppDbContext db, DateOnly from, DateOnly to)
        {
            var r = await Build(db, from, to);
            var csv = new StringBuilder("Section,Number,Date,Customer GSTIN,Customer,Rate,Taxable value,CGST,SGST,Total\r\n");
            void Row(params string[] cells) => csv.Append(string.Join(",", cells)).Append("\r\n");
            static string Date(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            static string Rate(decimal rate) => rate.ToString("0.##", CultureInfo.InvariantCulture);
            foreach (var b in r.B2b)
            {
                Row("B2B", SalesReports.Cell(b.InvoiceNumber), Date(b.Date), SalesReports.Cell(b.BuyerGstin), SalesReports.Cell(b.BuyerName),
                    string.Join(" ", b.Rates.Select(Rate)), SalesReports.Money(b.TaxableValue), SalesReports.Money(b.Cgst), SalesReports.Money(b.Sgst), SalesReports.Money(b.Total));
            }
            foreach (var t in r.B2cByRate)
                Row("B2C", "", "", "", "", Rate(t.TaxRate), SalesReports.Money(t.TaxableValue), SalesReports.Money(t.Cgst), SalesReports.Money(t.Sgst),
                    SalesReports.Money(t.TaxableValue + t.Cgst + t.Sgst));
            foreach (var n in r.CreditNotes)
                Row("Credit note", SalesReports.Cell(n.Number), Date(n.Date), SalesReports.Cell(n.BuyerGstin), "", "",
                    SalesReports.Money(-n.TaxableValue), SalesReports.Money(-n.Cgst), SalesReports.Money(-n.Sgst), SalesReports.Money(-n.Total));
            if (r.OutsideGstBillCount > 0)
                Row("Outside GST", "", "", "", "", "", SalesReports.Money(0m), SalesReports.Money(0m), SalesReports.Money(0m), SalesReports.Money(r.OutsideGstTotal));
            Row("Net", "", "", "", "", "", SalesReports.Money(r.NetTaxableValue), SalesReports.Money(r.NetCgst), SalesReports.Money(r.NetSgst),
                SalesReports.Money(r.NetTaxableValue + r.NetCgst + r.NetSgst));
            return csv.ToString();
        }
    }
}
