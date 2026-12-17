# Loyalty (`Modules/Loyalty`)

- **What it does**: Customer profiles, phone lookup, points balance, visit history, loyalty settings, bill earn/redeem rules (`LoyaltyRules`) and PDPA/privacy guest forget endpoint (`Modules/Loyalty/Loyalty.cs`).
- **Main flow**: `/api/customers` endpoints enforce role (`admin`/`manager`/`cashier`) plus `Capabilities.Loyalty`. `BillService` calls `LoyaltyRules` for points earned on paid bills, points spent (`Points` payment) and reversal on voids/credit notes.
- **Rules**:
  - `/api/customers` requires `Capabilities.Loyalty` (off -> 403 C6 message).
  - Forgetting a customer or changing loyalty settings is restricted to `admin` and `manager` (cashier gets 403).
  - Queries must stay isolated to `CurrentTenantId` and `CurrentOutletId`.
  - CUST1a: `CustomerRequest.Details` null keeps the guest's email, birthday, anniversary, no messages and favourite; history and reorder are in `Modules/Billing/CustomerHistory.cs`.
- **Test skeleton**:
```csharp
public class MyLoyaltyTests : IClassFixture<WebApplicationFactory<Program>> {
    private readonly WebApplicationFactory<Program> _factory;
    public MyLoyaltyTests(WebApplicationFactory<Program> f) => _factory = f;
    private WebApplicationFactory<Program> Build() {
        var dbName = Guid.NewGuid().ToString();
        return _factory.WithWebHostBuilder(b => b.ConfigureServices(s => {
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
  - `CustomersPage.test.jsx`: wait with `{ timeout: 5000 }` on the first `findBy*` after render.
  - Points reversal must still work when `Capabilities.Loyalty` was turned off after the bill was paid (`LoyaltyOnBillsCapabilityTests`).
  - `Customer` is an ignored cross-module name in `ArchitectureScanner`, but new logic still belongs inside `Modules/Loyalty/`.
