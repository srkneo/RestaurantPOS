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
- **Bills (RTL03)**: `RetailSales.cs` (`/api/retail/sales`, `/api/retail/discounts`), maths in `RetailPricing.Fill`:
  - Prices include GST. A bill discount (only from the owner's `RetailDiscount` list, percent with an optional cap) is shared over the lines by value, the last line taking the rounding rest; GST per line from what is left; HSN summary per HSN + rate, CGST = half rounded, SGST = the rest.
  - Bill rounded to the rupee (`RoundOff`); `Saving` = MRP total less the bill. Lines keep a copy of name, prices and tax, so a paid bill never changes.
  - Pay with cash and/or UPI only (no card). UPI may not be more than the bill; change comes from cash. `/quote` prices without saving.
  - Hold: `hold: true` (at most 20 held per business); pay a held bill with `heldSaleId` at today's prices. Only held bills can be removed. Numbers 1, 2, 3... per business on payment (unique index, retried on a clash).
  - Pieces and packs take whole quantities; kg and litre up to 3 decimals.
- **Watch out**:
  - Use unique type names (`RetailProduct`, `RetailBill`...): the QA1 scan flags any name that is declared in another module.
