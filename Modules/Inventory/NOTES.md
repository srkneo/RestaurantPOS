# Inventory (`Modules/Inventory`)

- **What it does**: Tracks raw stock items and moves (`Stock.cs`), dish ingredient recipes (`Recipes.cs`), direct sell-from-stock links (`StockLinkEndpoints.cs` / `StockLink.cs`) and low-stock/usage reporting.
- **Main flow**: Endpoints on `/api/stock`, `/api/menu/{id}/recipe`, and `/api/menu/{id}/stock-link` update `StockItems`, `StockMoves`, `RecipeLines` and `StockLinks`; actual sale deductions run automatically inside `Shared/AppDbContext.Recipes.cs` on completed orders, and credit note reversals run in `Shared/AppDbContext.StockReturns.cs`.
- **Rules**:
  - Route group `/api/stock` and stock-links require `Capabilities.Stock`; recipe routes require `Capabilities.Recipes`.
  - A `MenuItem` cannot have both a `RecipeLine` and a `StockLink` (refused with 400).
  - Unit kinds must match (`kg`/`g` <-> `kg`, `litre`/`ml` <-> `l`, `piece` <-> `pcs`); quantities keep 3 decimals.
- **Test skeleton**:
```csharp
public class MyInventoryTests : IClassFixture<WebApplicationFactory<Program>> {
    private readonly WebApplicationFactory<Program> _factory;
    public MyInventoryTests(WebApplicationFactory<Program> f) => _factory = f;
    private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1") {
        var c = f.CreateClient(); c.DefaultRequestHeaders.Add("X-Test-Role", role); c.DefaultRequestHeaders.Add("X-Test-Tenant", tenant); return c;
    }
    private static int SeedItem(WebApplicationFactory<Program> f, int tenantId = 1, string unit = "kg") {
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.CurrentTenantId = tenantId;
        var cat = new MenuCategory { Name = "Cat", SortOrder = 1 }; db.MenuCategories.Add(cat); db.SaveChanges();
        var item = new MenuItem { Name = "Item", Price = 100m, Category = "Cat", CategoryId = cat.Id, SellUnit = unit };
        db.MenuItems.Add(item); db.SaveChanges();
        return item.Id;
    }
}
```
- **Common mistakes**:
  - In-memory DB seeds 0 `MenuItems` and 0 `StockItems`: always create them explicitly in test setup.
  - Decimal precision fixes need a `[Collection("Postgres")]` test (`StockByWeightPostgresTests.cs`).
  - `Returned` moves cannot be posted manually through `/api/stock/{id}/moves`.
