# Retail (`Modules/Retail`)

- **What it does**: grocery and supermarket billing (D-Mart style), switched on per business by the `retail` capability. RTL01: product master (`/api/retail/products`).
- **Main flow**: `RetailEndpoints.MapRetailEndpoints` (called from Program.cs) maps every retail endpoint; `RetailProducts.cs` validates with `RetailRules` and saves `RetailProduct` with its `RetailBarcode` rows.
- **Rules**:
  - Self-contained: retail never uses menu items, bills, tables, tokens, kitchen stations or reservations. `RetailGuardTests` fails on any allowed-dependency line from Retail, so retail has its own products, bills and payments.
  - Tables live in the `retail` schema (`ToTable(name, "retail")` in `Shared/AppDbContext.Retail.cs`), listed in `docs/schema-plan.md`.
  - Prices include GST. Selling price is never above MRP. Units: piece, kg, litre, pack (kg and litre are loose, 3 decimals).
  - Barcodes are stored upper case, unique in a business (index TenantId + Code); 13-digit codes must pass the EAN-13 check digit. Short codes are upper case and unique in a business.
  - Cashiers see no cost price (`costPrice` is null for them).
  - Search: name (case-insensitive), local name (Gujarati or Hindi, as typed), exact short code or barcode; 50 a page.
- **Screen**: `/retail/products` in `ClientApp/ClientApp/src/retail/` (RTL02); route in `modules/registry.js` with capability `retail`.
- **Watch out**:
  - Use unique type names (`RetailProduct`, `RetailBill`...): the QA1 scan flags any name that is declared in another module.
