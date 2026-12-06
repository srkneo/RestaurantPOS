# Orders (`Modules/Orders`)

- **What it does**: Creates and updates dine-in/takeaway orders (`OrderService.cs`, `OrderEndpoints.cs`), broadcasts live kitchen updates (`OrderHub.cs`), manages tables and merge/split (`TableEndpoints.cs`, `TableBoard.cs`) and handles anonymous guest table QR ordering (`/api/qr/{token}` in `QrOrdering.cs`).
- **Main flow**: `OrderEndpoints.cs` / `QrOrdering.cs` validate inputs -> `OrderService.cs` saves `KitchenOrders` & `OrderItems`, calculates prices from `MenuItems` (never trusting client prices), handles idempotency (`ClientOrderId`) and notifies `OrderHub`.
- **Rules**:
  - `Capabilities.Tables` gates `/api/tables`, clear, move, `/api/admin/tables`; `Capabilities.QrOrdering` gates QR ordering.
  - Simple counter businesses without `kitchen-screen` and `tokens` auto-complete orders on full bill payment (`CounterOrderCompletionTests`).
  - Public `/api/qr/{token}` must use signed tokens and rate limits, never plain table IDs.
- **Test skeleton**:
```csharp
public class MyOrderTests : IClassFixture<WebApplicationFactory<Program>> {
    private readonly WebApplicationFactory<Program> _factory;
    public MyOrderTests(WebApplicationFactory<Program> f) => _factory = f;
    private static WebApplicationFactory<Program> Build(WebApplicationFactory<Program> baseFactory) {
        var dbName = Guid.NewGuid().ToString();
        return baseFactory.WithWebHostBuilder(b => b.ConfigureServices(s => {
            s.RemoveAll(typeof(DbContextOptions<AppDbContext>));
            s.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
            s.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
            s.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
            s.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = o.DefaultAuthenticateScheme = o.DefaultChallengeScheme = "Test"; });
        }));
    }
    private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1") {
        var c = f.CreateClient(); c.DefaultRequestHeaders.Add("X-Test-Role", role); c.DefaultRequestHeaders.Add("X-Test-Tenant", tenant); return c;
    }
}
```
- **Common mistakes**:
  - `Program.cs` seeds 10 tables at startup; tests counting tables must remove seeded tables first.
  - `OrderItem.Measure` multiplies stock/recipe deductions (`0.25` for 250 g); pass `Measure` for weight items.
  - `e2e` tests must use `addOnPos(page, name)` because POS search matches dish names only.
