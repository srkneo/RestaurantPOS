using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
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
using POSSystem.Data;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // IMP1 (Mahesh, 22 Dec 2026): the shop's own products from an Excel workbook or a CSV file. Checked first; one bad row adds nothing.
    public class RetailProductImportTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailProductImportTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private WebApplicationFactory<Program> Build()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            client.DefaultRequestHeaders.Add("X-Test-Outlet", "1");
            client.DefaultRequestHeaders.Add("X-Test-User", $"{role}-1");
            return client;
        }

        private static async Task<JsonElement> Read(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.Clone();
        }

        private static Task<HttpResponseMessage> Send(HttpClient client, byte[] file, bool save = false, string name = "products.xlsx") =>
            client.PostAsync($"/api/retail/products/import?save={(save ? "true" : "false")}", new MultipartFormDataContent { { new ByteArrayContent(file), "file", name } });

        private static Task<HttpResponseMessage> SendCsv(HttpClient client, string csv, bool save = false) => Send(client, Encoding.UTF8.GetBytes(csv), save, "products.csv");

        private static List<List<string>> Table(params string[] lines) => lines.Select(l => l.Split('|').ToList()).ToList();

        // A small workbook as Excel writes it: shared strings, numbers in their raw form, the wanted sheet behind another file name.
        private static byte[] Workbook(string sheetData, string strings = "", string target = "worksheets/sheet7.xml")
        {
            const string Main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
            const string Rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
            using var memory = new MemoryStream();
            using (var zip = new ZipArchive(memory, ZipArchiveMode.Create, true))
            {
                void Add(string path, string xml)
                {
                    using var writer = new StreamWriter(zip.CreateEntry(path).Open(), new UTF8Encoding(false));
                    writer.Write(xml);
                }
                Add("xl/workbook.xml", $"<workbook xmlns=\"{Main}\" xmlns:r=\"{Rel}\"><sheets><sheet name=\"Items\" sheetId=\"3\" r:id=\"rId9\"/><sheet name=\"Other\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>");
                Add("xl/_rels/workbook.xml.rels", $"<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"t\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"rId9\" Type=\"t\" Target=\"{target}\"/></Relationships>");
                Add("xl/sharedStrings.xml", $"<sst xmlns=\"{Main}\">{strings}</sst>");
                Add("xl/worksheets/sheet1.xml", $"<worksheet xmlns=\"{Main}\"><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>wrong sheet</t></is></c></row></sheetData></worksheet>");
                Add("xl/worksheets/sheet7.xml", $"<worksheet xmlns=\"{Main}\"><sheetData>{sheetData}</sheetData></worksheet>");
            }
            return memory.ToArray();
        }

        [Fact]
        public void A_workbook_gives_the_first_tab_with_whole_barcodes_and_clean_numbers()
        {
            var file = Workbook(
                "<row r=\"1\"><c r=\"A1\" t=\"s\"><v>0</v></c><c r=\"B1\" t=\"s\"><v>1</v></c><c r=\"D1\" t=\"inlineStr\"><is><t>MRP</t></is></c></row>" +
                "<row r=\"3\"><c r=\"A3\" t=\"s\"><v>2</v></c><c r=\"B3\"><v>8.90123456789E12</v></c><c r=\"C3\" t=\"b\"><v>1</v></c><c r=\"D3\"><v>28.100000000000001</v></c><c r=\"E3\" t=\"e\"><v>#N/A</v></c><c r=\"F3\" t=\"str\"><f>A1</f><v>made</v></c></row>",
                "<si><t>Name</t></si><si><t>Barcode</t></si><si><r><t>Amul </t></r><r><t>Butter</t></r><rPh><t>no</t></rPh></si>");
            var rows = RetailSheetReader.Read(file, 5000);
            Assert.Equal(3, rows.Count);
            Assert.Equal(new[] { "Name", "Barcode", "", "MRP" }, rows[0]);
            Assert.Empty(rows[1]);
            Assert.Equal(new[] { "Amul Butter", "8901234567890", "yes", "28.1", "", "made" }, rows[2]);
        }

        [Fact]
        public void Broken_and_old_files_say_what_to_do()
        {
            string Wrong(byte[] file) => Assert.Throws<RetailSheetReader.SheetException>(() => RetailSheetReader.Read(file, 100)).Message;
            Assert.Equal(RetailSheetReader.Unreadable, Wrong(new byte[] { (byte)'P', (byte)'K', 3, 4, 1, 2, 3 }));
            Assert.Equal(RetailSheetReader.OldExcel, Wrong(new byte[] { 0xD0, 0xCF, 0x11, 0xE0, 0, 0 }));
            Assert.Equal(RetailSheetReader.Unreadable, Wrong(Workbook("<row r=\"1\"><c r=\"A1\"><v>1</c></row>")));
            Assert.Equal(RetailSheetReader.Unreadable, Wrong(Workbook("", target: "worksheets/missing.xml")));
            // A file that calls in other files is refused, not opened.
            var bad = Workbook("");
            using (var memory = new MemoryStream())
            {
                using (var zip = new ZipArchive(memory, ZipArchiveMode.Create, true))
                using (var writer = new StreamWriter(zip.CreateEntry("xl/worksheets/sheet1.xml").Open()))
                    writer.Write("<!DOCTYPE x [<!ENTITY a SYSTEM \"file:///etc/passwd\">]><worksheet><sheetData><row><c t=\"inlineStr\"><is><t>&a;</t></is></c></row></sheetData></worksheet>");
                bad = memory.ToArray();
            }
            Assert.Equal(RetailSheetReader.Unreadable, Wrong(bad));
        }

        [Fact]
        public void Headings_of_other_software_are_understood_and_lines_above_them_skipped()
        {
            var (rows, errors, columns, ignored, problem) = RetailProductImport.Read(Table(
                "Shree Kirana||||||||",
                "Stock list 21/12/2026||||||||",
                "Sr|Item Name|EAN Code|Item Group|UOM|HSN/SAC|GST %|M.R.P.|Sale Rate|Pur. Rate|Closing Stock",
                "1|Tata Salt 1 kg|8901058000290|Staples|PKT|2501|0%|28|27.5|24|40",
                "2|Kaju loose|||KGS|802|GST 5%|0|900||-2",
                "||||||||||"));
            Assert.Null(problem);
            Assert.Empty(errors);
            Assert.Equal(new[] { "Sr", "Pur. Rate" }, ignored);
            Assert.Contains("Selling price (Sale Rate)", columns);
            var salt = rows[0];
            Assert.Equal((4, "Tata Salt 1 kg", "pack", "2501", 0m, 28m, 27.5m, 40m), (salt.Line, salt.Name, salt.Unit, salt.Hsn, salt.GstRate, salt.Mrp, salt.SellingPrice, salt.Stock));
            Assert.Equal(new[] { "8901058000290" }, salt.Barcodes);
            // One price is both prices, Excel's lost 0 of the HSN comes back, stock below 0 starts at 0.
            var kaju = rows[1];
            Assert.Equal(("kg", "0802", 5m, 900m, 900m, (decimal?)null), (kaju.Unit, kaju.Hsn, kaju.GstRate, kaju.Mrp, kaju.SellingPrice, kaju.Stock));
        }

        [Theory]
        [InlineData("|10|10|5|||", "Enter the product name.")]
        [InlineData("Soap|ten|10|5|||", "The MRP must be a number.")]
        [InlineData("Soap|||5|||", "Enter the MRP or the selling price (more than 0).")]
        [InlineData("Soap|10|10|7|||", "The GST rate 7 is not known. Use 0, 5, 12, 18, 28 or 40.")]
        [InlineData("Soap|10|10|5|crate||", "The unit crate is not known. Use piece, pack, kg or litre.")]
        [InlineData("Soap|10|10|5||8.90123E+12|", "Excel has shortened the barcode to 8.90123E+12. Save the file as an Excel workbook (.xlsx) and import that instead of the CSV.")]
        [InlineData("Soap|10|10|5|||many", "The stock must be a number, or empty.")]
        public void A_bad_row_says_what_is_wrong(string line, string message)
        {
            var (rows, errors, _, _, problem) = RetailProductImport.Read(Table("Name|MRP|Selling price|GST %|Unit|Barcode|Stock", line, "Good one|10|10|5|||"));
            Assert.Null(problem);
            Assert.Single(rows);
            Assert.Equal((2, message), (errors.Single().Line, errors.Single().Message));
        }

        [Fact]
        public void The_same_name_code_or_barcode_twice_is_refused_and_a_price_above_the_MRP_too()
        {
            var (_, errors, _, _, _) = RetailProductImport.Read(Table("Name|MRP|Selling price|Short code|Barcode",
                "Salt|28|27|11|111111", "SALT|28|27||", "Sugar|45|44|11|", "Tea|45|44||222222 111111", "Oil|100|101||"));
            Assert.Equal(new[] { 3, 4, 5, 6 }, errors.Select(e => e.Line));
            Assert.Equal("SALT is in the file twice (also in row 2).", errors[0].Message);
            Assert.Equal("Short code 11 is in the file twice (also in row 2).", errors[1].Message);
            Assert.Equal("Barcode 111111 is in the file twice (also in row 2).", errors[2].Message);
            Assert.Contains("MRP", errors[3].Message);
        }

        [Fact]
        public void A_file_without_headings_products_or_with_too_many_is_refused()
        {
            string? Problem(params string[] lines) => RetailProductImport.Read(Table(lines)).Problem;
            Assert.StartsWith("The file needs a row of headings", Problem("Salt|28|27", "Sugar|45|44"));
            Assert.Equal("There are no products under the headings.", Problem("Name|MRP", "|"));
            Assert.StartsWith("Import at most 5000 products at a time.", Problem(new[] { "Name|MRP" }.Concat(Enumerable.Range(1, 5001).Select(n => $"P{n}|10")).ToArray()));
        }

        [Fact]
        public async Task The_check_adds_nothing_and_the_save_adds_products_barcodes_and_opening_stock()
        {
            var f = Build();
            var owner = As(f, "admin");
            const string Csv = "Name,MRP,Selling price,Barcode,Unit,Stock,Category\nTata Salt 1 kg,28,27,8901058000290,pack,40,Staples\n\"Soap, red\",40,38,,piece,,\n";
            var check = await Read(await SendCsv(owner, Csv));
            Assert.Equal((false, 2, 0, 1), (check.GetProperty("saved").GetBoolean(), check.GetProperty("new").GetInt32(), check.GetProperty("skipped").GetInt32(), check.GetProperty("withStock").GetInt32()));
            Assert.Equal("Tata Salt 1 kg: MRP ₹28, price ₹27, GST 0%", check.GetProperty("sample")[0].GetString());
            Assert.Equal(0, (await Read(await owner.GetAsync("/api/retail/products?all=true"))).GetArrayLength());

            var saved = await Read(await SendCsv(owner, Csv, save: true));
            Assert.True(saved.GetProperty("saved").GetBoolean());
            var salt = await Read(await owner.GetAsync("/api/retail/products/code/8901058000290"));
            Assert.Equal("Tata Salt 1 kg", salt.GetProperty("name").GetString());
            var products = await Read(await owner.GetAsync("/api/retail/products?all=true"));
            Assert.Contains(products.EnumerateArray(), p => p.GetProperty("name").GetString() == "Soap, red");
            using (var scope = f.Services.CreateScope())
            {
                var move = Assert.Single(await scope.ServiceProvider.GetRequiredService<AppDbContext>().RetailStockMoves.IgnoreQueryFilters().ToListAsync());
                Assert.Equal((40m, RetailProductImport.OpeningNote, RetailStockMove.Count), (move.Quantity, move.Note, move.Kind));
            }

            // The same file again adds nothing twice and changes no price.
            var again = await Read(await SendCsv(owner, Csv.Replace(",28,27,", ",30,29,"), save: true));
            Assert.Equal((0, 2), (again.GetProperty("new").GetInt32(), again.GetProperty("skipped").GetInt32()));
            Assert.Equal(27m, (await Read(await owner.GetAsync("/api/retail/products/code/8901058000290"))).GetProperty("sellingPrice").GetDecimal());
        }

        [Fact]
        public async Task One_bad_row_adds_nothing_and_at_most_twenty_rows_are_named()
        {
            var f = Build();
            var owner = As(f, "admin");
            var lines = new[] { "Name,MRP", "Good,10" }.Concat(Enumerable.Range(1, 23).Select(n => $"Bad {n},x"));
            var refused = await Read(await SendCsv(owner, string.Join("\n", lines), save: true), HttpStatusCode.BadRequest);
            Assert.Equal("Nothing was added. Fix these rows and choose the file again.", refused.GetProperty("message").GetString());
            Assert.Equal(20, refused.GetProperty("rows").GetArrayLength());
            Assert.Equal("Row 3: The MRP must be a number.", refused.GetProperty("rows")[0].GetString());
            Assert.Equal(3, refused.GetProperty("more").GetInt32());
            Assert.Equal(0, (await Read(await owner.GetAsync("/api/retail/products?all=true"))).GetArrayLength());
            var noFile = await owner.PostAsync("/api/retail/products/import?save=true", new StringContent("{}", Encoding.UTF8, "application/json"));
            Assert.Equal("Choose an Excel or CSV file.", (await Read(noFile, HttpStatusCode.BadRequest)).GetProperty("message").GetString());
            Assert.Equal("The file is empty.", (await Read(await Send(owner, Array.Empty<byte>()), HttpStatusCode.BadRequest)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task Only_the_owner_and_manager_import_and_another_shop_gets_nothing()
        {
            var f = Build();
            const string Csv = "Name,MRP\nSalt,28\n";
            Assert.Equal(HttpStatusCode.Forbidden, (await SendCsv(As(f, "cashier"), Csv, save: true)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").GetAsync("/api/retail/products/import/sample.csv")).StatusCode);
            await Read(await SendCsv(As(f, "manager"), Csv, save: true));
            using var scope = f.Services.CreateScope();
            var all = await scope.ServiceProvider.GetRequiredService<AppDbContext>().RetailProducts.IgnoreQueryFilters().ToListAsync();
            Assert.Equal(1, Assert.Single(all).TenantId);
        }

        [Fact]
        public async Task The_sample_file_can_be_imported_as_it_is()
        {
            var f = Build();
            var owner = As(f, "admin");
            var sample = await (await owner.GetAsync("/api/retail/products/import/sample.csv")).Content.ReadAsByteArrayAsync();
            var saved = await Read(await Send(owner, sample, save: true, name: "products-sample.csv"));
            Assert.Equal((2, 2), (saved.GetProperty("new").GetInt32(), saved.GetProperty("withStock").GetInt32()));
            Assert.Equal(0, saved.GetProperty("ignored").GetArrayLength());
        }
    }
}
