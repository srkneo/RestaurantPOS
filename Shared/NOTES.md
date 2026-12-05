# Shared (`Shared`)

- **What it does**: Core infrastructure shared by modules: `AppDbContext` partials and global tenant filters, Identity cookie auth (`AuthSetup.cs`), 2FA (`AppTwoFactor.cs`, `PlatformOtp.cs`), passwords, request IDs (`RequestIds.cs`), Telegram error alerts (`ErrorAlerts.cs`), security events (`SecurityEvents.cs`), diagnostics (`Diagnostics.cs`), rate limits, Sentry/OpenTelemetry and seed data.
- **Main flow**: Requests get a `RequestId` (`X-Request-ID`), authenticate via cookie, hit EF `AppDbContext` scoped to `CurrentTenantId` / `CurrentOutletId`, and any logged errors enqueue into `ErrorAlertQueue` for batched Telegram alerts.
- **Rules**:
  - Core (`Shared/`) may reference module entities only via allowed lines in `Architecture/allowed-dependencies.txt`; never add module services/endpoints to `Shared/`.
  - `SaveChanges` fills `TenantId` and `OutletId` from `CurrentTenantId`/`CurrentOutletId` automatically.
  - `ErrorAlerts` must strip query strings and keep Telegram messages `<= 3900` chars.
- **Test skeleton**:
```csharp
public class MySharedTests : IClassFixture<WebApplicationFactory<Program>> {
    private readonly WebApplicationFactory<Program> _factory;
    public MySharedTests(WebApplicationFactory<Program> f) => _factory = f;
    private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1") {
        var c = f.CreateClient(); c.DefaultRequestHeaders.Add("X-Test-Role", role); c.DefaultRequestHeaders.Add("X-Test-Tenant", tenant); return c;
    }
    private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
}
```
- **Common mistakes**:
  - Tests inserting rows for another business MUST set `db.CurrentTenantId = otherId` BEFORE `db.Add(...)`.
  - Adding a cross-module reference in `Shared/` breaks `ArchitectureTests.NoNewDependencies`.
  - Writing plain strings to `jsonb` columns (`AuditLogs.Details`, `Capabilities`) passes InMemory but crashes PostgreSQL with 500.
