using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // GUIDE1 (Mahesh, 18 Dec 2026): the user guide is public (no sign-in) at /api/public/guide, per business type,
    // and only the listed pages are served (never the platform owner guide, the README or notes).
    public class UserGuideTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public UserGuideTests(WebApplicationFactory<Program> factory)
        {
            var dbName = Guid.NewGuid().ToString();
            _factory = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
            }));
        }

        private static string Root()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj"))) dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        private async Task<(HttpStatusCode Status, string Body, string? Type)> Get(string url)
        {
            var client = _factory.CreateClient();   // no sign-in
            var res = await client.GetAsync(url);
            return (res.StatusCode, await res.Content.ReadAsStringAsync(), res.Content.Headers.ContentType?.MediaType);
        }

        [Fact]
        public async Task GUIDE1_Home_IsPublic_AndListsTheBusinessTypes()
        {
            var (status, body, type) = await Get("/api/public/guide");
            Assert.Equal(HttpStatusCode.OK, status);
            Assert.Equal("text/html", type);
            Assert.Contains("How to use AllInOne POS", body);
            foreach (var t in OutletTypes.All) Assert.Contains(WebUtility.HtmlEncode(t.Name), body);
            Assert.Contains("/api/public/guide/02-first-time-setup-for-a-new-restaurant-owner", body);
        }

        [Fact]
        public async Task GUIDE1_APage_IsPublic_AndItsLinksStayInTheGuide()
        {
            var (status, body, _) = await Get("/api/public/guide/03-taking-orders-and-billing-cashier-and-waiter");
            Assert.Equal(HttpStatusCode.OK, status);
            Assert.Contains("<h1", body);
            Assert.Contains("Table view", body);
            Assert.Contains("href=\"/api/public/guide/keyboard-shortcuts", body);
            Assert.DoesNotContain(".md\"", body);
        }

        [Fact]
        public async Task GUIDE1_ABusinessType_ShowsOnlyItsPages()
        {
            var (_, restaurant, _) = await Get("/api/public/guide?type=restaurant");
            Assert.Contains("/api/public/guide/07-reservations?type=restaurant", restaurant);
            Assert.Contains("/api/public/guide/04-kitchen-screen-and-token-screen?type=restaurant", restaurant);
            var tea = OutletTypes.All.First(t => !t.Capabilities.Contains(Capabilities.Reservations) && !t.Capabilities.Contains(Capabilities.KitchenScreen)
                && !t.Capabilities.Contains(Capabilities.Tokens));
            var (_, stall, _) = await Get("/api/public/guide?type=" + tea.Key);
            Assert.Contains(WebUtility.HtmlEncode(tea.Name), stall);
            Assert.DoesNotContain("/api/public/guide/07-reservations", stall);
            Assert.DoesNotContain("/api/public/guide/04-kitchen-screen-and-token-screen", stall);
            Assert.Contains("/api/public/guide/03-taking-orders-and-billing-cashier-and-waiter?type=" + tea.Key, stall);
        }

        [Fact]
        public async Task GUIDEFIX1_Bakery_DoesNotListTableQrGuide()
        {
            var (_, restaurant, _) = await Get("/api/public/guide?type=restaurant");
            Assert.Contains("/api/public/guide/09-guests-table-qr-ordering-and-feedback-qr?type=restaurant", restaurant);
            var (_, bakery, _) = await Get("/api/public/guide?type=bakery");
            Assert.DoesNotContain("/api/public/guide/09-guests-table-qr-ordering-and-feedback-qr", bakery);
        }

        [Fact]
        public async Task GUIDE1_Search_FindsThePage()
        {
            var (status, body, _) = await Get("/api/public/guide?q=Customer%20left");
            Assert.Equal(HttpStatusCode.OK, status);
            Assert.Contains("/api/public/guide/03-taking-orders-and-billing-cashier-and-waiter", body);
            var (_, none, _) = await Get("/api/public/guide?q=zzqqxxnothing");
            Assert.Contains("Nothing found", none);
        }

        [Theory]
        [InlineData("11-platform-owner-guide-mahesh")]
        [InlineData("README")]
        [InlineData("readme")]
        [InlineData("process-note")]
        [InlineData("..%2F..%2Fappsettings")]
        [InlineData("no-such-page")]
        public async Task GUIDE1_Negative_PrivateOrUnknownPages_AreNotServed(string slug)
        {
            var (status, body, _) = await Get("/api/public/guide/" + slug);
            Assert.Equal(HttpStatusCode.NotFound, status);
            Assert.Contains("Page not found", body);
            Assert.Contains("href=\"/api/public/guide\"", body);
            Assert.DoesNotContain("platform owner", body, StringComparison.OrdinalIgnoreCase);
        }

        [Fact]
        public async Task GUIDE1_Negative_NoPageCarriesScriptsOrThePlatformOwnerGuide()
        {
            foreach (var page in UserGuide.PagesFor(UserGuide.FolderOf(Root()), null))
            {
                var (status, body, _) = await Get("/api/public/guide/" + UserGuide.SlugOf(page));
                Assert.Equal(HttpStatusCode.OK, status);
                Assert.DoesNotContain("<script", body, StringComparison.OrdinalIgnoreCase);
                Assert.DoesNotContain("11-platform-owner-guide", body);
            }
            Assert.DoesNotContain(UserGuide.Pages, p => p.File.StartsWith("11-", StringComparison.Ordinal) || p.File == "README.md");
        }

        // GUIDE2 (owner, 28 Dec 2026): pictures instead of empty places for them.
        [Fact]
        public async Task GUIDE2_EveryPicture_IsThere_WithWordsAndFullSize()
        {
            var pictures = 0;
            foreach (var page in UserGuide.PagesFor(UserGuide.FolderOf(Root()), null))
            {
                var (_, body, _) = await Get("/api/public/guide/" + UserGuide.SlugOf(page));
                Assert.DoesNotContain("Screenshot:", body);
                foreach (Match img in Regex.Matches(body, "<img src=\"([^\"]+)\" alt=\"([^\"]*)\""))
                {
                    pictures++;
                    Assert.NotEmpty(img.Groups[2].Value);
                    Assert.Contains($"<figure><a href=\"{img.Groups[1].Value}\">", body);
                    Assert.Contains($"<figcaption>{img.Groups[2].Value}</figcaption>", body);
                    var (status, _, type) = await Get(img.Groups[1].Value);
                    Assert.True(status == HttpStatusCode.OK && type == "image/jpeg", $"{page.File}: {img.Groups[1].Value} is missing. Run scripts/guide-shots.ps1.");
                }
            }
            Assert.True(pictures >= 20, $"Only {pictures} pictures in the guide");
        }

        [Theory]
        [InlineData("no-such-picture.jpg")]
        [InlineData("pos.png")]
        [InlineData("POS.jpg")]
        [InlineData("..%2F02-first-time-setup-for-a-new-restaurant-owner.md")]
        [InlineData("..%2F..%2F..%2Fappsettings.json")]
        public async Task GUIDE2_Negative_OnlyPicturesOfTheGuide_AreServed(string name)
        {
            Assert.Equal(HttpStatusCode.NotFound, (await Get("/api/public/guide/img/" + name)).Item1);
        }

        [Fact]
        public async Task GUIDE2_TitlesHaveNoFileNumbers_AndAPageNumberIsALinkWithItsName()
        {
            var (_, body, _) = await Get("/api/public/guide/02-first-time-setup-for-a-new-restaurant-owner?type=restaurant");
            Assert.Contains(">First-time setup for a new business (owner)</h1>", body);
            Assert.DoesNotContain(">2. First-time setup", body);
            Assert.DoesNotContain(">3. Taking orders", body);
            Assert.Contains("(see page <a href=\"/api/public/guide/03-taking-orders-and-billing-cashier-and-waiter\">Taking orders and billing (cashier and waiter)</a>)", body);
            Assert.DoesNotMatch(@"[ (]page [0-9]", body);
        }

        [Fact]
        public void GUIDE1_ThePagesArePublishedWithTheApp()
        {
            var csproj = File.ReadAllText(Path.Combine(Root(), "RestaurantPOS.csproj"));
            Assert.Contains("<None Update=\"docs/user-guide/*.md\"", csproj);
            Assert.Contains("<None Update=\"docs/user-guide/img/*.jpg\"", csproj);
            Assert.Contains("CopyToPublishDirectory=\"PreserveNewest\"", csproj);
            Assert.Contains("Include=\"Markdig\"", csproj);
            Assert.Contains("<None Update=\"docs/user-guide/11-*.md;docs/user-guide/README.md;docs/user-guide/process-note.md\" CopyToOutputDirectory=\"Never\" CopyToPublishDirectory=\"Never\" />", csproj);
        }
    }
}
