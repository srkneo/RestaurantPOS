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
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // ADD1a (Mahesh, 10 Dec): add-on groups with rules (choose exactly 1 / up to N), extra price by size, shared groups.
    public class AddOnGroupTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string GroupsUrl = "/api/admin/menu/addon-groups";
        private readonly WebApplicationFactory<Program> _factory;

        public AddOnGroupTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int PizzaId, int BreadId, int Regular, int Large, int Cheese);

        // No-GST restaurant with a table, Pizza (Regular 250 / Large 350, extra cheese +30) and Garlic bread 120.
        private Setup Build()
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var outlet = db.Outlets.Single(o => o.Id == 1);
            var settings = outlet.GetSettings();
            settings.TaxMode = TaxMode.None;
            outlet.Settings = settings.ToJson();
            var category = new MenuCategory { Name = "Pizzas", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "A7", QRCodeString = "add1-a7", SortOrder = 70 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var pizza = new MenuItem { Name = "Pizza", Price = 250m, Category = "Pizzas", CategoryId = category.Id, TaxRate = 5m };
            var bread = new MenuItem { Name = "Garlic bread", Price = 120m, Category = "Pizzas", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.AddRange(pizza, bread);
            db.SaveChanges();
            var regular = new ItemVariant { MenuItemId = pizza.Id, Name = "Regular", Price = 250m, SortOrder = 0 };
            var large = new ItemVariant { MenuItemId = pizza.Id, Name = "Large", Price = 350m, SortOrder = 1 };
            var cheese = new ItemAddOn { MenuItemId = pizza.Id, Name = "Extra cheese", Price = 30m, SortOrder = 0 };
            db.ItemVariants.AddRange(regular, large);
            db.ItemAddOns.Add(cheese);
            db.SaveChanges();
            return new Setup(f, table.Id, pizza.Id, bread.Id, regular.Id, large.Id, cheese.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static readonly object Crust = new
        {
            name = "Crust", minChoices = 1, maxChoices = 1,
            choices = new object[]
            {
                new { name = "Thin", price = 0m },
                new { name = "Cheese burst", price = 60m, sizePrices = new object[] { new { size = "Large", price = 90m } } }
            }
        };

        private static readonly object Toppings = new
        {
            name = "Toppings", minChoices = 0, maxChoices = 3,
            choices = new object[]
            {
                new { name = "Olives", price = 20m, sizePrices = new object[] { new { size = "large", price = 40m } } },
                new { name = "Corn", price = 15m },
                new { name = "Paneer", price = 30m },
                new { name = "Jalapeno", price = 25m }
            }
        };

        private static async Task<JsonElement> NewGroup(Setup s, object body)
        {
            var res = await As(s.Factory, "admin").PostAsync(GroupsUrl, Json(body));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            return await Read(res);
        }

        private static int Id(JsonElement group) => group.GetProperty("id").GetInt32();

        private static int ChoiceId(JsonElement group, string name) =>
            group.GetProperty("choices").EnumerateArray().Single(c => c.GetProperty("name").GetString() == name).GetProperty("id").GetInt32();

        private static async Task Attach(Setup s, int itemId, params int[] groupIds)
        {
            var res = await As(s.Factory, "admin").PutAsync($"/api/admin/menu/items/{itemId}/addon-groups", Json(new { groupIds }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        }

        private static Task<HttpResponseMessage> Order(Setup s, object line) =>
            As(s.Factory, "cashier").PostAsync("/api/orders", Json(new { table = s.TableId, items = new[] { line }, clientOrderId = Guid.NewGuid() }));

        private static async Task<int> Place(Setup s, object line)
        {
            var res = await Order(s, line);
            Assert.True(res.StatusCode == HttpStatusCode.OK, await res.Content.ReadAsStringAsync());
            return (await Read(res)).GetProperty("orderId").GetInt32();
        }

        private static async Task<string> Refusal(Setup s, object line)
        {
            var res = await Order(s, line);
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            return (await Read(res)).GetProperty("message").GetString()!;
        }

        private static async Task<JsonElement> BillLine(Setup s, int orderId)
        {
            var res = await As(s.Factory, "cashier").PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.True(res.StatusCode == HttpStatusCode.Created, await res.Content.ReadAsStringAsync());
            return (await Read(res)).GetProperty("lines")[0];
        }

        private static async Task<JsonElement> PosItem(Setup s, string name)
        {
            var menu = await Read(await As(s.Factory, "cashier").GetAsync("/api/menuitems"));
            return menu.EnumerateArray().Single(m => m.GetProperty("name").GetString() == name);
        }

        private static async Task<JsonElement> AllGroups(Setup s, string role = "admin", string tenant = "1")
        {
            var res = await As(s.Factory, role, tenant).GetAsync(GroupsUrl);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            return await Read(res);
        }

        [Fact]
        public async Task ADD1a_ChooseExactly1_RefusesNoneOrTwo_AndOneIsBilledWithTheGroupName()
        {
            var s = Build();
            using var f = s.Factory;
            var crust = await NewGroup(s, Crust);
            await Attach(s, s.PizzaId, Id(crust));

            Assert.Equal("Choose 1 Crust for Pizza.", await Refusal(s, new { menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular }));
            Assert.Equal("Choose at most 1 Crust for Pizza.", await Refusal(s, new
            {
                menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular,
                choiceIds = new[] { ChoiceId(crust, "Thin"), ChoiceId(crust, "Cheese burst") }
            }));

            var orderId = await Place(s, new { menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular, choiceIds = new[] { ChoiceId(crust, "Thin") } });
            var line = await BillLine(s, orderId);
            Assert.Equal("Pizza (Regular) + Crust: Thin", line.GetProperty("itemName").GetString());
            Assert.Equal(250m, line.GetProperty("unitPrice").GetDecimal());
        }

        [Fact]
        public async Task ADD1a_UpTo3_RefusesAFourth_AndNoneIsFine()
        {
            var s = Build();
            using var f = s.Factory;
            var toppings = await NewGroup(s, Toppings);
            await Attach(s, s.PizzaId, Id(toppings));

            var four = new[] { ChoiceId(toppings, "Olives"), ChoiceId(toppings, "Corn"), ChoiceId(toppings, "Paneer"), ChoiceId(toppings, "Jalapeno") };
            Assert.Equal("Choose at most 3 Toppings for Pizza.", await Refusal(s, new { menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular, choiceIds = four }));
            await Place(s, new { menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular });
            await Place(s, new { menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular, choiceIds = four.Take(3).ToArray() });
        }

        [Fact]
        public async Task ADD1a_SizePrice_IsUsedForLarge_TheNormalPriceOtherwise_AndTheOrderKeepsTheChoiceIds()
        {
            var s = Build();
            using var f = s.Factory;
            var crust = await NewGroup(s, Crust);
            var toppings = await NewGroup(s, Toppings);
            await Attach(s, s.PizzaId, Id(crust), Id(toppings));
            var burst = ChoiceId(crust, "Cheese burst");
            var olives = ChoiceId(toppings, "Olives");
            var corn = ChoiceId(toppings, "Corn");

            // Large: cheese burst 90 and olives 40 (size prices), corn 15 (no size price) -> 350 + 90 + 40 + 15.
            var largeOrder = await Place(s, new { menuItemId = s.PizzaId, quantity = 2, variantId = s.Large, choiceIds = new[] { corn, olives, burst } });
            var line = await BillLine(s, largeOrder);
            Assert.Equal("Pizza (Large) + Crust: Cheese burst, Toppings: Olives & Corn", line.GetProperty("itemName").GetString());
            Assert.Equal(495m, line.GetProperty("unitPrice").GetDecimal());

            var order = await Read(await As(f, "cashier").GetAsync($"/api/orders/{largeOrder}"));
            var item = order.GetProperty("items")[0];
            Assert.Equal(new[] { burst, olives, corn }, item.GetProperty("choiceIds").EnumerateArray().Select(x => x.GetInt32()).ToArray());
            Assert.Equal("Crust: Cheese burst, Toppings: Olives & Corn", item.GetProperty("options").GetString());

            // Regular: the normal prices -> 250 + 60 + 20.
            var regularOrder = await Place(s, new { menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular, choiceIds = new[] { burst, olives } });
            Assert.Equal(330m, (await BillLine(s, regularOrder)).GetProperty("unitPrice").GetDecimal());

            // The POS menu shows the groups with their rules and size prices.
            var pizza = await PosItem(s, "Pizza");
            var groups = pizza.GetProperty("groups");
            Assert.Equal(2, groups.GetArrayLength());
            Assert.Equal("Crust", groups[0].GetProperty("name").GetString());
            Assert.Equal(1, groups[0].GetProperty("minChoices").GetInt32());
            Assert.Equal(3, groups[1].GetProperty("maxChoices").GetInt32());
            var burstDto = groups[0].GetProperty("choices")[1];
            Assert.Equal(90m, burstDto.GetProperty("sizePrices")[0].GetProperty("price").GetDecimal());
        }

        [Fact]
        public async Task ADD1a_SharedGroup_EditReachesEveryDish_AndADishCanDetachIt()
        {
            var s = Build();
            using var f = s.Factory;
            var toppings = await NewGroup(s, Toppings);
            await Attach(s, s.PizzaId, Id(toppings));
            await Attach(s, s.BreadId, Id(toppings));
            Assert.Equal(2, (await AllGroups(s))[0].GetProperty("usedBy").GetInt32());

            var edited = new
            {
                name = "Toppings", minChoices = 0, maxChoices = 3,
                choices = new object[] { new { id = ChoiceId(toppings, "Olives"), name = "Olives", price = 25m }, new { name = "Mushroom", price = 35m } }
            };
            var res = await As(f, "manager").PutAsync($"{GroupsUrl}/{Id(toppings)}", Json(edited));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);

            foreach (var dish in new[] { "Pizza", "Garlic bread" })
            {
                var group = (await PosItem(s, dish)).GetProperty("groups")[0];
                Assert.Equal(new[] { "Olives", "Mushroom" }, group.GetProperty("choices").EnumerateArray().Select(c => c.GetProperty("name").GetString()));
                Assert.Equal(25m, group.GetProperty("choices")[0].GetProperty("price").GetDecimal());
                Assert.Equal(ChoiceId(toppings, "Olives"), group.GetProperty("choices")[0].GetProperty("id").GetInt32());
            }

            await Attach(s, s.BreadId);
            Assert.Equal(1, (await AllGroups(s))[0].GetProperty("usedBy").GetInt32());
            Assert.Equal(0, (await PosItem(s, "Garlic bread")).GetProperty("groups").GetArrayLength());
            Assert.Equal("A choice made for Garlic bread is not on the menu.",
                await Refusal(s, new { menuItemId = s.BreadId, quantity = 1, choiceIds = new[] { ChoiceId(toppings, "Olives") } }));
            await Place(s, new { menuItemId = s.BreadId, quantity = 1 });
        }

        [Fact]
        public async Task ADD1a_AnotherBusinessesGroup_Is404_AndAnUnknownGroupCannotBeAttached()
        {
            var s = Build();
            using var f = s.Factory;
            var crust = await NewGroup(s, Crust);
            var other = As(f, "admin", "2");

            Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"{GroupsUrl}/{Id(crust)}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsync($"{GroupsUrl}/{Id(crust)}", Json(Crust))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await other.DeleteAsync($"{GroupsUrl}/{Id(crust)}")).StatusCode);
            Assert.Equal(0, (await AllGroups(s, "admin", "2")).GetArrayLength());

            var res = await As(f, "admin").PutAsync($"/api/admin/menu/items/{s.PizzaId}/addon-groups", Json(new { groupIds = new[] { Id(crust), 999999 } }));
            Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "admin").PutAsync("/api/admin/menu/items/999999/addon-groups", Json(new { groupIds = new[] { Id(crust) } }))).StatusCode);

            // Nothing was attached and the group is unchanged for its own business.
            var mine = await AllGroups(s);
            Assert.Equal(0, mine[0].GetProperty("usedBy").GetInt32());
            Assert.Equal("Crust", mine[0].GetProperty("name").GetString());
        }

        [Fact]
        public async Task ADD1a_CashierAndWaiter_Get403_TheManagerMayEdit()
        {
            var s = Build();
            using var f = s.Factory;
            foreach (var role in new[] { "cashier", "waiter" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).PostAsync(GroupsUrl, Json(Crust))).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).GetAsync(GroupsUrl)).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).PutAsync($"/api/admin/menu/items/{s.PizzaId}/addon-groups", Json(new { groupIds = Array.Empty<int>() }))).StatusCode);
            }
            Assert.Equal(0, (await AllGroups(s)).GetArrayLength());

            var res = await As(f, "manager").PostAsync(GroupsUrl, Json(Crust));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            Assert.Equal(1, (await AllGroups(s)).GetArrayLength());
        }

        [Fact]
        public async Task ADD1a_TheFormIsChecked_AndNothingWrongIsSaved()
        {
            var s = Build();
            using var f = s.Factory;
            await NewGroup(s, Crust);
            var admin = As(f, "admin");
            object[] TwoChoices() => new object[] { new { name = "A", price = 10m }, new { name = "B", price = 20m } };

            async Task<JsonElement> Errors(object body)
            {
                var res = await admin.PostAsync(GroupsUrl, Json(body));
                Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
                return (await Read(res)).GetProperty("errors");
            }

            Assert.True((await Errors(new { name = "Sauce", minChoices = 2, maxChoices = 1, choices = TwoChoices() })).TryGetProperty("maxChoices", out _));
            Assert.True((await Errors(new { name = "Sauce", minChoices = 0, maxChoices = 0, choices = TwoChoices() })).TryGetProperty("maxChoices", out _));
            Assert.True((await Errors(new { name = "Sauce", minChoices = -1, maxChoices = 2, choices = TwoChoices() })).TryGetProperty("minChoices", out _));
            Assert.True((await Errors(new { name = " ", minChoices = 0, maxChoices = 2, choices = TwoChoices() })).TryGetProperty("name", out _));
            Assert.True((await Errors(new { name = new string('x', 41), minChoices = 0, maxChoices = 2, choices = TwoChoices() })).TryGetProperty("name", out _));
            var dup = await Errors(new { name = "crust", minChoices = 0, maxChoices = 2, choices = TwoChoices() });
            Assert.Equal("There is already a group called crust.", dup.GetProperty("name")[0].GetString());
            Assert.True((await Errors(new { name = "Sauce", minChoices = 0, maxChoices = 2, choices = Array.Empty<object>() })).TryGetProperty("choices", out _));
            Assert.True((await Errors(new { name = "Sauce", minChoices = 3, maxChoices = 3, choices = TwoChoices() })).TryGetProperty("choices", out _));
            Assert.True((await Errors(new { name = "Sauce", minChoices = 0, maxChoices = 2, choices = new object[] { new { name = "A", price = -5m } } })).TryGetProperty("choices", out _));
            Assert.True((await Errors(new { name = "Sauce", minChoices = 0, maxChoices = 2, choices = new object[] { new { name = "A", price = 1m }, new { name = "a", price = 2m } } })).TryGetProperty("choices", out _));
            Assert.True((await Errors(new
            {
                name = "Sauce", minChoices = 0, maxChoices = 2,
                choices = new object[] { new { name = "A", price = 1m, sizePrices = new object[] { new { size = "Large", price = 0.001m } } } }
            })).TryGetProperty("choices", out _));

            Assert.Equal(1, (await AllGroups(s)).GetArrayLength());
        }

        [Fact]
        public async Task ADD1a_OldExtrasWithoutAGroup_WorkAsBefore_AndMixWithGroups()
        {
            var s = Build();
            using var f = s.Factory;
            var before = await BillLine(s, await Place(s, new { menuItemId = s.PizzaId, quantity = 1, variantId = s.Large, addOnIds = new[] { s.Cheese } }));
            Assert.Equal("Pizza (Large) + Extra cheese (+30.00)", before.GetProperty("itemName").GetString());
            Assert.Equal(380m, before.GetProperty("unitPrice").GetDecimal());
            Assert.Equal(0, (await PosItem(s, "Garlic bread")).GetProperty("groups").GetArrayLength());
            Assert.Equal(1, (await PosItem(s, "Pizza")).GetProperty("addOns").GetArrayLength());

            var crust = await NewGroup(s, Crust);
            await Attach(s, s.PizzaId, Id(crust));
            var mixed = await BillLine(s, await Place(s, new
            {
                menuItemId = s.PizzaId, quantity = 1, variantId = s.Large, addOnIds = new[] { s.Cheese }, choiceIds = new[] { ChoiceId(crust, "Thin") }
            }));
            Assert.Equal("Pizza (Large) + Extra cheese (+30.00), Crust: Thin", mixed.GetProperty("itemName").GetString());
            Assert.Equal(380m, mixed.GetProperty("unitPrice").GetDecimal());

            // A plain dish orders as before.
            await Place(s, new { menuItemId = s.BreadId, quantity = 2 });
        }

        [Fact]
        public async Task ADD1a_SoldOutChoice_IsRefused_AndASwitchedOffGroupIsNotAsked()
        {
            var s = Build();
            using var f = s.Factory;
            var crust = await NewGroup(s, Crust);
            var toppings = await NewGroup(s, Toppings);
            await Attach(s, s.PizzaId, Id(crust), Id(toppings));
            var olives = ChoiceId(toppings, "Olives");

            var soldOut = new
            {
                name = "Toppings", minChoices = 0, maxChoices = 3,
                choices = new object[] { new { id = olives, name = "Olives", price = 20m, isAvailable = false }, new { id = ChoiceId(toppings, "Corn"), name = "Corn", price = 15m } }
            };
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync($"{GroupsUrl}/{Id(toppings)}", Json(soldOut))).StatusCode);
            Assert.Equal("Olives is not available now.", await Refusal(s, new
            {
                menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular, choiceIds = new[] { ChoiceId(crust, "Thin"), olives }
            }));

            var crustOff = new
            {
                name = "Crust", minChoices = 1, maxChoices = 1, isAvailable = false,
                choices = new object[] { new { id = ChoiceId(crust, "Thin"), name = "Thin", price = 0m } }
            };
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync($"{GroupsUrl}/{Id(crust)}", Json(crustOff))).StatusCode);
            await Place(s, new { menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular });
            Assert.Equal("A choice made for Pizza is not on the menu.", await Refusal(s, new
            {
                menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular, choiceIds = new[] { ChoiceId(crust, "Thin") }
            }));
            Assert.Equal(1, (await PosItem(s, "Pizza")).GetProperty("groups").GetArrayLength());
        }

        [Fact]
        public async Task ADD1a_DeletingAGroup_RemovesItFromDishes_AndPastBillsKeepTheirText()
        {
            var s = Build();
            using var f = s.Factory;
            var crust = await NewGroup(s, Crust);
            await Attach(s, s.PizzaId, Id(crust));
            var orderId = await Place(s, new { menuItemId = s.PizzaId, quantity = 1, variantId = s.Large, choiceIds = new[] { ChoiceId(crust, "Cheese burst") } });

            Assert.Equal(HttpStatusCode.NoContent, (await As(f, "admin").DeleteAsync($"{GroupsUrl}/{Id(crust)}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "admin").DeleteAsync($"{GroupsUrl}/{Id(crust)}")).StatusCode);
            Assert.Equal(0, (await AllGroups(s)).GetArrayLength());
            Assert.Equal(0, (await PosItem(s, "Pizza")).GetProperty("groups").GetArrayLength());
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.Equal(0, db.MenuItemAddOnGroups.Count());
                Assert.Equal(0, db.AddOnChoices.Count());
                Assert.Equal(0, db.AddOnChoiceSizePrices.Count());
            }

            await Place(s, new { menuItemId = s.PizzaId, quantity = 1, variantId = s.Regular });
            var line = await BillLine(s, orderId);
            Assert.Equal("Pizza (Large) + Crust: Cheese burst", line.GetProperty("itemName").GetString());
            Assert.Equal(440m, line.GetProperty("unitPrice").GetDecimal());
        }
    }
}
