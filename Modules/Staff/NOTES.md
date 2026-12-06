# Staff (`Modules/Staff`)

- **What it does**: Owner-only management of business staff accounts (`Modules/Staff/StaffEndpoints.cs`): list, create, change roles/active status (`admin`, `manager`, `cashier`, `waiter`, `kitchen`), reset passwords.
- **Main flow**: Requests to `/api/staff` require role `admin`, interact with ASP.NET Core Identity `UserManager<AppUser>` and `AppDbContext` filtered by `CurrentTenantId`, and write audit entries on changes.
- **Rules**:
  - Only `admin` (owner) can call `/api/staff`; managers, cashiers, waiters, kitchen and platform cannot manage another tenant's staff here (403/filtered).
  - Never expose password hashes or another tenant's users.
  - Approval PINs (`PUT /api/staff/{id}/pin`) live in `Modules/Billing/ApprovalEndpoints.cs`.
- **Test skeleton**:
```csharp
public class MyStaffTests : IClassFixture<WebApplicationFactory<Program>> {
    private readonly WebApplicationFactory<Program> _factory;
    public MyStaffTests(WebApplicationFactory<Program> f) => _factory = f;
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
  - Startup seeds default staff users for tenant 1; create unique emails per test.
  - Check both role 403 (`cashier`, `manager`) and cross-tenant isolation (`X-Test-Tenant: 2`) for update/disable endpoints.
  - Password rules enforce Identity complexity; use realistic passwords in tests.
