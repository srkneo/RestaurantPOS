using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using POSSystem.Billing;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // OFFA1a (28 Dec 2026): the phone version works out its own bills (ClientApp/ClientApp/src/phone/money.js). Both sides check the same
    // 500 bills in money-cases.json (amounts in paise, rates in hundredths). When a money rule changes here, it must change there too.
    public class PhoneMoneyCasesTests
    {
        private static string CasesFile()
        {
            var folder = new DirectoryInfo(AppContext.BaseDirectory);
            while (folder != null && !File.Exists(Path.Combine(folder.FullName, "RestaurantPOS.csproj"))) folder = folder.Parent;
            Assert.NotNull(folder);
            return Path.Combine(folder!.FullName, "ClientApp", "ClientApp", "src", "phone", "money-cases.json");
        }

        private static int Paise(decimal rupees) => (int)(rupees * 100m);
        private static decimal Rupees(JsonElement value) => value.GetInt32() / 100m;

        [Fact]
        public void The_phone_and_the_server_work_out_the_same_500_bills()
        {
            using var document = JsonDocument.Parse(File.ReadAllText(CasesFile()));
            var cases = document.RootElement.EnumerateArray().ToList();
            Assert.Equal(500, cases.Count);
            foreach (var c in cases)
            {
                var mode = Enum.Parse<TaxMode>(c.GetProperty("mode").GetString()!);
                var included = c.GetProperty("included").GetBoolean();
                var lines = c.GetProperty("lines").EnumerateArray().Select(l => new BillLineInput("x", l[0].GetInt32(), Rupees(l[1]), Rupees(l[2]))).ToList();
                var charges = new List<ChargeInput>();
                if (c.GetProperty("packing").GetInt32() > 0) charges.Add(new ChargeInput("Packing", "Packing charge", Rupees(c.GetProperty("packing"))));
                if (c.GetProperty("delivery").GetInt32() > 0) charges.Add(new ChargeInput("Delivery", "Delivery charge", Rupees(c.GetProperty("delivery"))));

                var items = BillCalculator.Calculate(lines, mode, included, Rupees(c.GetProperty("discount")));
                var (bill, chargeLines) = BillCalculator.AddCharges(items, charges, mode, included);

                var want = c.GetProperty("want");
                var got = new[] { bill.ItemsTotal, bill.TaxableValue, bill.Cgst, bill.Sgst, bill.RoundOff, bill.Total }.Select(Paise);
                Assert.Equal(new[] { "items", "taxable", "cgst", "sgst", "roundOff", "total" }.Select(name => want.GetProperty(name).GetInt32()), got);
                Assert.Equal(want.GetProperty("rows").EnumerateArray().Select(r => (r[0].GetInt32(), r[1].GetInt32(), r[2].GetInt32())),
                    bill.Lines.Concat(chargeLines).Select(l => (Paise(l.Discount), Paise(l.TaxableValue), Paise(l.Cgst))));
            }
        }
    }
}
