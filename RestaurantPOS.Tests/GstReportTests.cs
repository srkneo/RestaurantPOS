using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // GST1b1: GST report for a date range (tax by rate, B2B and B2C, credit notes, outside GST, invoice series)
    // and the GSTR-1 export of a month (JSON for the GST offline tool, CSV for the accountant).
    public class GstReportTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string OwnGstin = "24ABCDE1234F1Z5";
        private const string BuyerGstin = "27AAACC1206D1ZM";
        private const string December = "/api/reports/gst?from=2026-12-01&to=2026-12-31";
        private const string MonthMessage = "Use month=YYYY-MM.";
        private readonly WebApplicationFactory<Program> _factory;

        public GstReportTests(WebApplicationFactory<Program> factory) => _factory = factory;

        // Business 1 (GSTIN 24ABCDE1234F1Z5). December 2026: B2B bill 11 (5%, 1000), B2C bill 12 (5% 200 + 18% 100),
        // void bill 13, outside-GST bill 14 (500, tax mode None), B2C bill 15 (5%, 100) cancelled by credit note 1 on 10 Dec.
        // Bill 10 on 30 Nov; credit note 2 on 5 Jan 2027 cancels bill 11; another business has a B2B bill in December.
        private WebApplicationFactory<Program> Build(bool withGstin = true)
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));

            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var outlet = db.Outlets.Single(o => o.Id == 1);
            outlet.Gstin = withGstin ? OwnGstin : null;
            var order = new KitchenOrder { OrderType = OrderType.Takeaway, TokenNumber = 1, Status = OrderStatus.Received };
            db.KitchenOrders.Add(order);
            db.SaveChanges();

            db.Bills.Add(GstBill(order.Id, 10, new DateOnly(2026, 11, 30), BillStatus.Paid, null, Line(5m, 80m)));
            var b2b = GstBill(order.Id, 11, new DateOnly(2026, 12, 2), BillStatus.Paid, BuyerGstin, Line(5m, 1000m));
            b2b.CustomerName = "Acme Foods";
            b2b.BuyerAddress = "Ring Road, Surat";
            b2b.CreditedAt = DateTime.UtcNow;
            db.Bills.Add(b2b);
            db.Bills.Add(GstBill(order.Id, 12, new DateOnly(2026, 12, 3), BillStatus.Paid, null, Line(5m, 200m), Line(18m, 100m)));
            db.Bills.Add(GstBill(order.Id, 13, new DateOnly(2026, 12, 4), BillStatus.Void, null, Line(5m, 400m)));
            var outside = GstBill(order.Id, 14, new DateOnly(2026, 12, 5), BillStatus.Paid, null, Line(0m, 500m));
            outside.TaxMode = TaxMode.None;
            outside.OutsideGst = true;
            outside.Gstin = null;
            db.Bills.Add(outside);
            var credited = GstBill(order.Id, 15, new DateOnly(2026, 12, 6), BillStatus.Paid, null, Line(5m, 100m));
            credited.CreditedAt = DateTime.UtcNow;
            db.Bills.Add(credited);
            db.SaveChanges();
            db.CreditNotes.Add(Note(1, credited, new DateOnly(2026, 12, 10)));
            db.CreditNotes.Add(Note(2, b2b, new DateOnly(2027, 1, 5)));
            db.SaveChanges();

            var otherTenant = new Tenant { Name = "Other Biz", IsActive = true };
            db.Tenants.Add(otherTenant);
            db.SaveChanges();
            var otherOutlet = new Outlet { TenantId = otherTenant.Id, Name = "Main", Gstin = "24AAACC1206D1ZM" };
            db.Outlets.Add(otherOutlet);
            db.SaveChanges();
            db.CurrentTenantId = otherTenant.Id;
            db.CurrentOutletId = otherOutlet.Id;
            var otherOrder = new KitchenOrder { OrderType = OrderType.Takeaway, TokenNumber = 1, CustomerName = "Other", Status = OrderStatus.Received };
            db.KitchenOrders.Add(otherOrder);
            db.SaveChanges();
            var otherBill = GstBill(otherOrder.Id, 11, new DateOnly(2026, 12, 2), BillStatus.Paid, BuyerGstin, Line(5m, 700m));
            otherBill.Gstin = "24AAACC1206D1ZM";
            db.Bills.Add(otherBill);
            db.SaveChanges();
            return f;
        }

        private static BillLine Line(decimal rate, decimal taxable)
        {
            var half = BillCalculator.Paise(taxable * rate / 200m);
            return new BillLine
            {
                ItemName = $"Dish {rate}", Quantity = 1, UnitPrice = taxable, TaxRate = rate, Amount = taxable,
                TaxableValue = taxable, Cgst = half, Sgst = half,
            };
        }

        private static Bill GstBill(int orderId, int sequence, DateOnly date, BillStatus status, string? buyerGstin, params BillLine[] lines)
        {
            var taxable = lines.Sum(l => l.TaxableValue);
            var cgst = lines.Sum(l => l.Cgst);
            var sgst = lines.Sum(l => l.Sgst);
            var bill = new Bill
            {
                KitchenOrderId = orderId, InvoiceNumber = $"INV/26-27/{sequence:000000}", FinancialYear = 2026, Sequence = sequence,
                BusinessDate = date, TaxMode = TaxMode.Regular, ItemsTotal = taxable, TaxableValue = taxable, Cgst = cgst, Sgst = sgst,
                Total = taxable + cgst + sgst, OrderLabel = "Takeaway", TokenNumber = sequence, Status = status,
                Gstin = OwnGstin, BuyerGstin = buyerGstin,
            };
            if (status == BillStatus.Void)
            {
                bill.VoidReason = "Wrong table";
                bill.VoidedAt = DateTime.UtcNow;
            }
            if (status == BillStatus.Paid) bill.PaidAt = DateTime.UtcNow;
            bill.Lines.AddRange(lines);
            return bill;
        }

        private static CreditNote Note(int sequence, Bill bill, DateOnly date) => new()
        {
            BillId = bill.Id, Number = $"CN/26-27/{sequence:000000}", FinancialYear = 2026, Sequence = sequence, BusinessDate = date,
            Reason = "Food was cold", TaxableValue = bill.TaxableValue, Cgst = bill.Cgst, Sgst = bill.Sgst, Total = bill.Total,
            RefundMethod = PaymentMethod.Cash, RefundAmount = bill.Total,
        };

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<string?> Message(HttpResponseMessage response) => (await Read(response)).GetProperty("message").GetString();

        private static List<JsonElement> Rows(JsonElement parent, string name) => parent.GetProperty(name).EnumerateArray().ToList();

        private static JsonElement Rate(List<JsonElement> rows, string rateName, decimal rate) =>
            rows.Single(x => x.GetProperty(rateName).GetDecimal() == rate);

        [Fact]
        public async Task GstReport_SplitsByRate_B2bAndB2c_AndSubtractsCreditNotes()
        {
            using var f = Build();
            var response = await As(f, "manager").GetAsync(December);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var r = await Read(response);

            Assert.Equal(OwnGstin, r.GetProperty("gstin").GetString());
            Assert.Equal(3, r.GetProperty("gstBillCount").GetInt32());
            Assert.Equal(1400m, r.GetProperty("taxableValue").GetDecimal());
            Assert.Equal(41.5m, r.GetProperty("cgst").GetDecimal());
            Assert.Equal(41.5m, r.GetProperty("sgst").GetDecimal());
            Assert.Equal(1483m, r.GetProperty("total").GetDecimal());

            var byRate = Rows(r, "byRate");
            Assert.Equal(2, byRate.Count);
            Assert.Equal(1300m, Rate(byRate, "taxRate", 5m).GetProperty("taxableValue").GetDecimal());
            Assert.Equal(32.5m, Rate(byRate, "taxRate", 5m).GetProperty("cgst").GetDecimal());
            Assert.Equal(100m, Rate(byRate, "taxRate", 18m).GetProperty("taxableValue").GetDecimal());
            Assert.Equal(9m, Rate(byRate, "taxRate", 18m).GetProperty("sgst").GetDecimal());

            var b2c = Rows(r, "b2cByRate");
            Assert.Equal(300m, Rate(b2c, "taxRate", 5m).GetProperty("taxableValue").GetDecimal());
            Assert.Equal(7.5m, Rate(b2c, "taxRate", 5m).GetProperty("cgst").GetDecimal());
            Assert.Equal(100m, Rate(b2c, "taxRate", 18m).GetProperty("taxableValue").GetDecimal());

            var b2b = Assert.Single(Rows(r, "b2b"));
            Assert.Equal("INV/26-27/000011", b2b.GetProperty("invoiceNumber").GetString());
            Assert.Equal("2026-12-02", b2b.GetProperty("date").GetString());
            Assert.Equal(BuyerGstin, b2b.GetProperty("buyerGstin").GetString());
            Assert.Equal("Acme Foods", b2b.GetProperty("buyerName").GetString());
            Assert.Equal(1000m, b2b.GetProperty("taxableValue").GetDecimal());
            Assert.Equal(1050m, b2b.GetProperty("total").GetDecimal());

            var note = Assert.Single(Rows(r, "creditNotes"));
            Assert.Equal("CN/26-27/000001", note.GetProperty("number").GetString());
            Assert.Equal("INV/26-27/000015", note.GetProperty("billNumber").GetString());
            Assert.Equal("2026-12-10", note.GetProperty("date").GetString());
            Assert.Equal(100m, note.GetProperty("taxableValue").GetDecimal());
            Assert.Equal(105m, note.GetProperty("total").GetDecimal());
            Assert.Equal(100m, r.GetProperty("creditTaxableValue").GetDecimal());
            Assert.Equal(2.5m, r.GetProperty("creditCgst").GetDecimal());
            Assert.Equal(2.5m, r.GetProperty("creditSgst").GetDecimal());

            Assert.Equal(1300m, r.GetProperty("netTaxableValue").GetDecimal());
            Assert.Equal(39m, r.GetProperty("netCgst").GetDecimal());
            Assert.Equal(39m, r.GetProperty("netSgst").GetDecimal());

            Assert.Equal(1, r.GetProperty("outsideGstBillCount").GetInt32());
            Assert.Equal(500m, r.GetProperty("outsideGstTotal").GetDecimal());
            Assert.Equal(0, r.GetProperty("compositionBillCount").GetInt32());

            var documents = Rows(r, "documents");
            Assert.Equal(2, documents.Count);
            var invoices = documents.Single(d => d.GetProperty("kind").GetString() == "Invoices");
            Assert.Equal("INV/26-27/000011", invoices.GetProperty("first").GetString());
            Assert.Equal("INV/26-27/000015", invoices.GetProperty("last").GetString());
            Assert.Equal(5, invoices.GetProperty("issued").GetInt32());
            Assert.Equal(1, invoices.GetProperty("cancelled").GetInt32());
            var notes = documents.Single(d => d.GetProperty("kind").GetString() == "Credit notes");
            Assert.Equal("CN/26-27/000001", notes.GetProperty("first").GetString());
            Assert.Equal(1, notes.GetProperty("issued").GetInt32());
        }

        [Fact]
        public async Task GstReport_TaxEqualsTheSalesReport()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var gst = await Read(await manager.GetAsync(December));
            var sales = await Read(await manager.GetAsync("/api/reports/sales?from=2026-12-01&to=2026-12-31"));

            Assert.Equal(sales.GetProperty("cgst").GetDecimal(), gst.GetProperty("cgst").GetDecimal());
            Assert.Equal(sales.GetProperty("sgst").GetDecimal(), gst.GetProperty("sgst").GetDecimal());
            Assert.Equal(sales.GetProperty("creditTotal").GetDecimal(), Rows(gst, "creditNotes").Sum(n => n.GetProperty("total").GetDecimal()));
            var salesRates = Rows(sales, "taxSummary");
            var gstRates = Rows(gst, "byRate");
            Assert.Equal(salesRates.Count, gstRates.Count);
            foreach (var row in salesRates)
            {
                var rate = row.GetProperty("taxRate").GetDecimal();
                Assert.Equal(row.GetProperty("taxableValue").GetDecimal(), Rate(gstRates, "taxRate", rate).GetProperty("taxableValue").GetDecimal());
                Assert.Equal(row.GetProperty("cgst").GetDecimal(), Rate(gstRates, "taxRate", rate).GetProperty("cgst").GetDecimal());
            }
        }

        [Fact]
        public async Task GstReport_LeavesOutOtherMonthsAndAnotherBusiness()
        {
            using var f = Build();
            var november = await Read(await As(f, "manager").GetAsync("/api/reports/gst?from=2026-11-30"));
            Assert.Equal(1, november.GetProperty("gstBillCount").GetInt32());
            Assert.Equal(80m, november.GetProperty("taxableValue").GetDecimal());
            Assert.Empty(Rows(november, "b2b"));
            Assert.Empty(Rows(november, "creditNotes"));

            var december = await Read(await As(f, "manager").GetAsync(December));
            Assert.DoesNotContain(Rows(december, "b2b"), b => b.GetProperty("total").GetDecimal() == 735m);
            Assert.Equal(3, december.GetProperty("gstBillCount").GetInt32());
        }

        [Fact]
        public async Task GstReport_RefusesWrongDatesAndStaffRoles()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var badFrom = await manager.GetAsync("/api/reports/gst?from=12-01-2026");
            Assert.Equal(HttpStatusCode.BadRequest, badFrom.StatusCode);
            Assert.Equal("Use from=YYYY-MM-DD.", await Message(badFrom));
            var backwards = await manager.GetAsync("/api/reports/gst?from=2026-12-31&to=2026-12-01");
            Assert.Equal(HttpStatusCode.BadRequest, backwards.StatusCode);
            Assert.Equal("The end date is before the start date.", await Message(backwards));
            var tooLong = await manager.GetAsync("/api/reports/gst?from=2026-01-01&to=2026-12-31");
            Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
            Assert.Equal("Choose at most 92 days.", await Message(tooLong));

            foreach (var role in new[] { "cashier", "waiter", "kitchen" })
            {
                foreach (var url in new[] { December, "/api/reports/gstr1.json?month=2026-12", "/api/reports/gstr1.csv?month=2026-12" })
                {
                    var refused = await As(f, role).GetAsync(url);
                    Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
                }
            }
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync(December)).StatusCode);
        }

        [Fact]
        public async Task Gstr1Json_HasB2bB2csHsnNilAndDocumentSeries()
        {
            using var f = Build();
            var response = await As(f, "manager").GetAsync("/api/reports/gstr1.json?month=2026-12");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
            Assert.Contains("gstr1-2026-12.json", response.Content.Headers.ContentDisposition?.ToString());
            var g = await Read(response);

            Assert.Equal(OwnGstin, g.GetProperty("gstin").GetString());
            Assert.Equal("122026", g.GetProperty("fp").GetString());

            var party = Assert.Single(Rows(g, "b2b"));
            Assert.Equal(BuyerGstin, party.GetProperty("ctin").GetString());
            var invoice = Assert.Single(Rows(party, "inv"));
            Assert.Equal("INV/26-27/000011", invoice.GetProperty("inum").GetString());
            Assert.Equal("02-12-2026", invoice.GetProperty("idt").GetString());
            Assert.Equal(1050m, invoice.GetProperty("val").GetDecimal());
            Assert.Equal("24", invoice.GetProperty("pos").GetString());
            Assert.Equal("N", invoice.GetProperty("rchrg").GetString());
            Assert.Equal("R", invoice.GetProperty("inv_typ").GetString());
            var item = Assert.Single(Rows(invoice, "itms"));
            Assert.Equal(1, item.GetProperty("num").GetInt32());
            Assert.Equal(1000m, item.GetProperty("itm_det").GetProperty("txval").GetDecimal());
            Assert.Equal(5m, item.GetProperty("itm_det").GetProperty("rt").GetDecimal());
            Assert.Equal(25m, item.GetProperty("itm_det").GetProperty("camt").GetDecimal());
            Assert.Equal(25m, item.GetProperty("itm_det").GetProperty("samt").GetDecimal());

            // B2C small: bills minus the credit note of bill 15, per rate, intra-state.
            var b2cs = Rows(g, "b2cs");
            Assert.Equal(2, b2cs.Count);
            Assert.Equal(200m, Rate(b2cs, "rt", 5m).GetProperty("txval").GetDecimal());
            Assert.Equal(5m, Rate(b2cs, "rt", 5m).GetProperty("camt").GetDecimal());
            Assert.Equal(100m, Rate(b2cs, "rt", 18m).GetProperty("txval").GetDecimal());
            Assert.Equal(9m, Rate(b2cs, "rt", 18m).GetProperty("samt").GetDecimal());
            Assert.Equal("INTRA", b2cs[0].GetProperty("sply_ty").GetString());
            Assert.Equal("OE", b2cs[0].GetProperty("typ").GetString());
            Assert.Equal("24", b2cs[0].GetProperty("pos").GetString());
            Assert.Empty(Rows(g, "cdnr"));

            // GSTHSN1: customers with a GSTIN and all others stand in two lists, and there is no list for both.
            Assert.Equal(new[] { "hsn_b2b", "hsn_b2c" }, g.GetProperty("hsn").EnumerateObject().Select(p => p.Name));
            var hsnB2b = Assert.Single(Rows(g.GetProperty("hsn"), "hsn_b2b"));
            Assert.Equal(("996331", 1, 5m, 1000m, 25m, 25m), (hsnB2b.GetProperty("hsn_sc").GetString(), hsnB2b.GetProperty("num").GetInt32(), hsnB2b.GetProperty("rt").GetDecimal(),
                hsnB2b.GetProperty("txval").GetDecimal(), hsnB2b.GetProperty("camt").GetDecimal(), hsnB2b.GetProperty("samt").GetDecimal()));
            var hsnB2c = Rows(g.GetProperty("hsn"), "hsn_b2c");
            Assert.Equal(new[] { 1, 2 }, hsnB2c.Select(r => r.GetProperty("num").GetInt32()));
            Assert.Equal(200m, Rate(hsnB2c, "rt", 5m).GetProperty("txval").GetDecimal());
            Assert.Equal(5m, Rate(hsnB2c, "rt", 5m).GetProperty("camt").GetDecimal());
            Assert.Equal(100m, Rate(hsnB2c, "rt", 18m).GetProperty("txval").GetDecimal());

            var nil = Assert.Single(Rows(g.GetProperty("nil"), "inv"));
            Assert.Equal("INTRAB2C", nil.GetProperty("sply_ty").GetString());
            Assert.Equal(500m, nil.GetProperty("ngsup_amt").GetDecimal());

            var docs = Rows(g.GetProperty("doc_issue"), "doc_det");
            Assert.Equal(2, docs.Count);
            Assert.Equal(1, docs[0].GetProperty("doc_num").GetInt32());
            var series = Assert.Single(Rows(docs[0], "docs"));
            Assert.Equal("INV/26-27/000011", series.GetProperty("from").GetString());
            Assert.Equal("INV/26-27/000015", series.GetProperty("to").GetString());
            Assert.Equal(5, series.GetProperty("totnum").GetInt32());
            Assert.Equal(1, series.GetProperty("cancel").GetInt32());
            Assert.Equal(4, series.GetProperty("net_issue").GetInt32());
            Assert.Equal(5, docs[1].GetProperty("doc_num").GetInt32());
            Assert.Equal("CN/26-27/000001", Assert.Single(Rows(docs[1], "docs")).GetProperty("from").GetString());
        }

        [Fact]
        public async Task Gstr1Json_CreditNoteOfAB2bBill_GoesToCdnrInItsOwnMonth()
        {
            using var f = Build();
            var g = await Read(await As(f, "manager").GetAsync("/api/reports/gstr1.json?month=2027-01"));

            Assert.Equal("012027", g.GetProperty("fp").GetString());
            Assert.Empty(Rows(g, "b2b"));
            Assert.Empty(Rows(g, "b2cs"));
            var party = Assert.Single(Rows(g, "cdnr"));
            Assert.Equal(BuyerGstin, party.GetProperty("ctin").GetString());
            var note = Assert.Single(Rows(party, "nt"));
            Assert.Equal("C", note.GetProperty("ntty").GetString());
            Assert.Equal("CN/26-27/000002", note.GetProperty("nt_num").GetString());
            Assert.Equal("05-01-2027", note.GetProperty("nt_dt").GetString());
            Assert.Equal(1050m, note.GetProperty("val").GetDecimal());
            Assert.Equal(1000m, Assert.Single(Rows(note, "itms")).GetProperty("itm_det").GetProperty("txval").GetDecimal());

            Assert.Empty(Rows(g.GetProperty("hsn"), "hsn_b2c"));
            var hsn = Assert.Single(Rows(g.GetProperty("hsn"), "hsn_b2b"));
            Assert.Equal(-1000m, hsn.GetProperty("txval").GetDecimal());
            Assert.Equal(-25m, hsn.GetProperty("camt").GetDecimal());
            var docs = Assert.Single(Rows(g.GetProperty("doc_issue"), "doc_det"));
            Assert.Equal(5, docs.GetProperty("doc_num").GetInt32());
            Assert.Equal(0m, Assert.Single(Rows(g.GetProperty("nil"), "inv")).GetProperty("ngsup_amt").GetDecimal());
        }

        [Fact]
        public async Task Gstr1_RefusesABadMonth_AndJsonNeedsAGstin()
        {
            using var f = Build();
            var manager = As(f, "manager");
            foreach (var month in new[] { "", "2026-13", "2026-1", "abcd-ef", "2026-12-01" })
            {
                foreach (var file in new[] { "gstr1.json", "gstr1.csv" })
                {
                    var refused = await manager.GetAsync($"/api/reports/{file}?month={month}");
                    Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
                    Assert.Equal(MonthMessage, await Message(refused));
                }
            }

            using var noGstin = Build(withGstin: false);
            var json = await As(noGstin, "manager").GetAsync("/api/reports/gstr1.json?month=2026-12");
            Assert.Equal(HttpStatusCode.BadRequest, json.StatusCode);
            Assert.Equal(GstReports.NoGstinMessage, await Message(json));
            Assert.Equal("Add your GSTIN in Store first: GSTR-1 is filed for a GSTIN.", GstReports.NoGstinMessage);
            Assert.Equal(HttpStatusCode.OK, (await As(noGstin, "manager").GetAsync("/api/reports/gstr1.csv?month=2026-12")).StatusCode);
        }

        [Fact]
        public async Task Gstr1Csv_ListsB2bB2cCreditNotesOutsideGstAndNet()
        {
            using var f = Build();
            var response = await As(f, "manager").GetAsync("/api/reports/gstr1.csv?month=2026-12");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("text/csv", response.Content.Headers.ContentType?.MediaType);
            Assert.Contains("gstr1-2026-12.csv", response.Content.Headers.ContentDisposition?.ToString());
            var csv = Encoding.UTF8.GetString(await response.Content.ReadAsByteArrayAsync()).TrimStart('﻿');

            Assert.StartsWith("Section,Number,Date,Customer GSTIN,Customer,Rate,Taxable value,CGST,SGST,Total\r\n", csv);
            Assert.Contains("B2B,INV/26-27/000011,2026-12-02,27AAACC1206D1ZM,Acme Foods,5,1000.00,25.00,25.00,1050.00\r\n", csv);
            Assert.Contains("B2C,,,,,5,300.00,7.50,7.50,315.00\r\n", csv);
            Assert.Contains("B2C,,,,,18,100.00,9.00,9.00,118.00\r\n", csv);
            Assert.Contains("Credit note,CN/26-27/000001,2026-12-10,,,,-100.00,-2.50,-2.50,-105.00\r\n", csv);
            Assert.Contains("Outside GST,,,,,,0.00,0.00,0.00,500.00\r\n", csv);
            Assert.Contains("Net,,,,,,1300.00,39.00,39.00,1378.00\r\n", csv);
            Assert.DoesNotContain("INV/26-27/000013", csv);
            Assert.DoesNotContain("700.00", csv);
        }
    }
}
