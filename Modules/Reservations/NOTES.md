# Reservations (`Modules/Reservations`)

- **What it does**: Manages upcoming customer table and party reservations (`Modules/Reservations/Reservations.cs`) behind `Capabilities.Reservations`.
- **Main flow**: The `/api/reservations` route group enforces `admin/manager/cashier/waiter` role authorization followed by `.RequireCapability(Capabilities.Reservations)`, reads/writes `Reservation` rows on `AppDbContext` filtered by `CurrentOutletId`, and powers `ReservationsPage.jsx` plus the POS table-grid upcoming badge.
- **Rules**:
  - Every endpoint under `/api/reservations` sits behind `RequireCapability(Capabilities.Reservations)` (business without it receives 403 C6 JSON).
  - `kitchen` role gets plain role 403 before capability checks run.
  - All reservation timestamps are UTC (`DateTime.UtcNow`) and tenant/outlet scoped.
- **Test skeleton**:
```csharp
public class MyReservationTests : IClassFixture<WebApplicationFactory<Program>> {
    private readonly WebApplicationFactory<Program> _factory;
    public MyReservationTests(WebApplicationFactory<Program> f) => _factory = f;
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
  - POS table grid fetches `/api/reservations/upcoming`: it must treat 403 quietly as no bookings when reservations are switched off.
  - Creating another tenant's reservation in tests requires `db.CurrentTenantId = otherTenantId` before `Add(...)`.
  - Keep `Reservations` free of direct queries against other modules' private tables (`allowed-dependencies.txt` permits only reading `RestaurantTables`).
