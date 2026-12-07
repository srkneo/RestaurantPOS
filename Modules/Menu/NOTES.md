# Menu (`Modules/Menu`)

- **What it does**: Public/staff menu listing (`/api/menuitems`, `/api/stations`), owner/manager menu CRUD (`/api/admin/menu`), item photos (`MenuPhotos.cs`, `PixabayPhotos.cs`), favourites, sell units (`piece`/`kg`/`litre`), item sizes and add-ons (`MenuOptionsEndpoints.cs`), combos (`Combos.cs`), kitchen stations (`StationEndpoints.cs`), CSV import (`MenuImportEndpoints.cs`) and menu photo/AI scan (`MenuScan.cs`).
- **Main flow**: Requests hit endpoints in `MenuEndpoints` / `MenuPhotos` / `PixabayPhotos` / `MenuOptionsEndpoints` / `Combos` -> `MenuItemService` & `MenuItemRepository` -> `AppDbContext` (`MenuCategories`, `MenuItems`, `MenuItemPhotos`, `ItemVariants`, `ItemAddOns`, `ComboParts`, `KitchenStations`).
- **Rules**:
  - POS search matches `item.name` only (never category name).
  - Favourites cap at 24 per outlet; `GET /api/menuitems` orders favourites cleanly for the POS All chip.
  - Sell unit `kg` or `litre` enables the `How much?` quantity/weight flow on POS.
- **Test skeleton**:
```csharp
public class MyMenuTests : IClassFixture<WebApplicationFactory<Program>> {
    private readonly WebApplicationFactory<Program> _factory;
    public MyMenuTests(WebApplicationFactory<Program> f) => _factory = f;
    private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1") {
        var c = f.CreateClient(); c.DefaultRequestHeaders.Add("X-Test-Role", role); c.DefaultRequestHeaders.Add("X-Test-Tenant", tenant); return c;
    }
    private static (int CatId, int ItemId) SeedMenu(WebApplicationFactory<Program> f, int tenantId = 1) {
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.CurrentTenantId = tenantId;
        var cat = new MenuCategory { Name = "Starters", SortOrder = 1 }; db.MenuCategories.Add(cat); db.SaveChanges();
        var item = new MenuItem { Name = "Paneer", Price = 180m, Category = "Starters", CategoryId = cat.Id };
        db.MenuItems.Add(item); db.SaveChanges();
        return (cat.Id, item.Id);
    }
}
```
- **Common mistakes**:
  - Startup seeds 0 menu items: tests using `.First()` on `MenuItems` fail unless setup seeds them.
  - Cloud menu sync stamps must advance when menu items change (`MenuSyncGuardTests`).
  - Adding fields to `/api/menuitems` DTOs can break exact-match assertions in `MenuPage.test.jsx`.
