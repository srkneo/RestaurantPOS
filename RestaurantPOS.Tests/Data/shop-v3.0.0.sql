-- INT3: a shop as version 3.0.0 saved it: the hand-worked grocery book (GroceryBook.cs) and a restaurant book, made with
-- that version's own API. Never edit the rows: UpgradePostgresTests brings them to the newest version and checks the totals.
INSERT INTO billing."BillCounters" ("TenantId", "OutletId", "FinancialYear", "LastNumber") VALUES
	(1, 1, 2026, 6),
	(1, 2, 2026, 1),
	(2, 3, 2026, 1);
INSERT INTO core."Tenants" ("Id", "Name", "IsActive", "CreatedAt", "OwnerPhone", "PaidUntil", "Plan", "Capabilities", "OutletType", "AutoSuspend", "GraceDays", "PriceTier", "LaunchOfferUntil") VALUES
	(1, 'My Restaurant', true, '2026-11-14 05:30:00+05:30', NULL, NULL, NULL, NULL, NULL, true, NULL, NULL, NULL),
	(2, 'Other Business', true, '2026-12-22 08:21:42.206956+05:30', NULL, NULL, NULL, NULL, NULL, true, NULL, NULL, NULL);
INSERT INTO core."Outlets" ("Id", "TenantId", "Name", "TimeZone", "BusinessDayStartHour", "Settings", "CreatedAt", "Address", "Fssai", "Gstin", "Phone", "ReceiptFooter", "ReceiptHeader") VALUES
	(1, 1, 'Main', 'Asia/Kolkata', 4, '{"upiId": null, "taxMode": 1, "upiName": null, "payFirst": null, "askGuests": "off", "touchSize": "normal", "billPrefix": "INV", "dueEnabled": false, "firstToken": 1, "logoOnBill": false, "paperWidth": 80, "tokenSound": "voice", "billQrOnBill": false, "menuTextSize": "normal", "defaultMenuId": null, "dineInEnabled": true, "packingCharge": 0, "printLanguage": "en", "showPosPhotos": true, "simpleCounter": false, "deliveryCharge": 0, "feedbackOnBill": false, "loyaltyEnabled": false, "maxDuePerGuest": 5000, "picturesOnBill": false, "quickAmountsKg": null, "deliveryEnabled": false, "googleReviewUrl": null, "maxItemQuantity": 99, "reprintNeedsPin": true, "takeawayEnabled": true, "defaultOrderType": 0, "lateAfterMinutes": 15, "openItemMaxPrice": 2000, "pricesIncludeTax": false, "smallChangeLimit": 5, "loyaltyPointValue": 1, "qrOrderingEnabled": false, "quickAmountsLitre": null, "readyTokenMinutes": 15, "shopPrinterDevice": null, "shopPrinterTarget": "none", "specifiedPremises": false, "takeawayNeedsName": false, "advanceLeadMinutes": 60, "allowSupportAccess": true, "shopPrinterAddress": null, "tokenVoiceLanguage": "en", "advanceOrdersEnabled": false, "kitchenScreenEnabled": false, "loyaltyRupeesPerPoint": 100, "cashierMaxDiscountPercent": null}', '2026-11-14 05:30:00+05:30', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, NULL),
	(2, 1, 'Second Outlet', 'Asia/Kolkata', 6, '{"upiId": null, "taxMode": 1, "upiName": null, "payFirst": null, "askGuests": "off", "touchSize": "normal", "billPrefix": "INV", "dueEnabled": false, "firstToken": 1, "logoOnBill": false, "paperWidth": 80, "tokenSound": "voice", "billQrOnBill": false, "menuTextSize": "normal", "defaultMenuId": null, "dineInEnabled": true, "packingCharge": 0, "printLanguage": "en", "showPosPhotos": true, "simpleCounter": false, "deliveryCharge": 0, "feedbackOnBill": false, "loyaltyEnabled": false, "maxDuePerGuest": 5000, "picturesOnBill": false, "quickAmountsKg": null, "deliveryEnabled": false, "googleReviewUrl": null, "maxItemQuantity": 99, "reprintNeedsPin": true, "takeawayEnabled": true, "defaultOrderType": 0, "lateAfterMinutes": 15, "openItemMaxPrice": 2000, "pricesIncludeTax": false, "smallChangeLimit": 5, "loyaltyPointValue": 1, "qrOrderingEnabled": false, "quickAmountsLitre": null, "readyTokenMinutes": 15, "shopPrinterDevice": null, "shopPrinterTarget": "none", "specifiedPremises": false, "takeawayNeedsName": false, "advanceLeadMinutes": 60, "allowSupportAccess": true, "shopPrinterAddress": null, "tokenVoiceLanguage": "en", "advanceOrdersEnabled": false, "kitchenScreenEnabled": false, "loyaltyRupeesPerPoint": 100, "cashierMaxDiscountPercent": null}', '2026-12-22 08:21:42.202826+05:30', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, NULL),
	(3, 2, 'Other Business Main', 'Asia/Kolkata', 4, '{"upiId": null, "taxMode": 1, "upiName": null, "payFirst": null, "askGuests": "off", "touchSize": "normal", "billPrefix": "INV", "dueEnabled": false, "firstToken": 1, "logoOnBill": false, "paperWidth": 80, "tokenSound": "voice", "billQrOnBill": false, "menuTextSize": "normal", "defaultMenuId": null, "dineInEnabled": true, "packingCharge": 0, "printLanguage": "en", "showPosPhotos": true, "simpleCounter": false, "deliveryCharge": 0, "feedbackOnBill": false, "loyaltyEnabled": false, "maxDuePerGuest": 5000, "picturesOnBill": false, "quickAmountsKg": null, "deliveryEnabled": false, "googleReviewUrl": null, "maxItemQuantity": 99, "reprintNeedsPin": true, "takeawayEnabled": true, "defaultOrderType": 0, "lateAfterMinutes": 15, "openItemMaxPrice": 2000, "pricesIncludeTax": false, "smallChangeLimit": 5, "loyaltyPointValue": 1, "qrOrderingEnabled": false, "quickAmountsLitre": null, "readyTokenMinutes": 15, "shopPrinterDevice": null, "shopPrinterTarget": "none", "specifiedPremises": false, "takeawayNeedsName": false, "advanceLeadMinutes": 60, "allowSupportAccess": true, "shopPrinterAddress": null, "tokenVoiceLanguage": "en", "advanceOrdersEnabled": false, "kitchenScreenEnabled": false, "loyaltyRupeesPerPoint": 100, "cashierMaxDiscountPercent": null}', '2026-12-22 08:21:42.270322+05:30', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, NULL),
	(4, 1, 'Second Shop', 'Asia/Kolkata', 4, '{}', '2026-12-22 08:21:46.287028+05:30', NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO restaurant."RestaurantTables" ("Id", "TableNumber", "QRCodeString", "CreatedAt", "CreatedBy", "OutletId", "TenantId", "UpdatedAt", "UpdatedBy", "IsActive", "SortOrder", "OrderToken", "Section") VALUES
	(1, '1', 'table-1-qr', '2026-12-22 08:21:40.313296+05:30', NULL, 1, 1, NULL, NULL, true, 1, NULL, NULL),
	(2, '2', 'table-2-qr', '2026-12-22 08:21:40.353348+05:30', NULL, 1, 1, NULL, NULL, true, 2, NULL, NULL),
	(3, '3', 'table-3-qr', '2026-12-22 08:21:40.353541+05:30', NULL, 1, 1, NULL, NULL, true, 3, NULL, NULL),
	(4, '4', 'table-4-qr', '2026-12-22 08:21:40.353559+05:30', NULL, 1, 1, NULL, NULL, true, 4, NULL, NULL),
	(5, '5', 'table-5-qr', '2026-12-22 08:21:40.353576+05:30', NULL, 1, 1, NULL, NULL, true, 5, NULL, NULL),
	(6, '6', 'table-6-qr', '2026-12-22 08:21:40.35359+05:30', NULL, 1, 1, NULL, NULL, true, 6, NULL, NULL),
	(7, '7', 'table-7-qr', '2026-12-22 08:21:40.353602+05:30', NULL, 1, 1, NULL, NULL, true, 7, NULL, NULL),
	(8, '8', 'table-8-qr', '2026-12-22 08:21:40.353613+05:30', NULL, 1, 1, NULL, NULL, true, 8, NULL, NULL),
	(9, '9', 'table-9-qr', '2026-12-22 08:21:40.353629+05:30', NULL, 1, 1, NULL, NULL, true, 9, NULL, NULL),
	(10, '10', 'table-10-qr', '2026-12-22 08:21:40.353642+05:30', NULL, 1, 1, NULL, NULL, true, 10, NULL, NULL);
INSERT INTO restaurant."KitchenOrders" ("Id", "TableId", "Status", "TokenNumber", "CreatedAt", "ClientOrderId", "CreatedBy", "OutletId", "TenantId", "UpdatedAt", "UpdatedBy", "BusinessDate", "CancelReason", "CancelledAt", "CompletedAt", "CustomerName", "CustomerPhone", "OrderType", "PreparingAt", "ReadyAt", "Version", "TakenBy", "TableFreedAt", "CalledAt", "DeliveryAddress", "ComplimentaryReason", "Guests") VALUES
	(1, NULL, 'Completed', 1, '2026-12-11 13:10:00+05:30', '33d333dc-cad2-42d1-afa9-d6bfba2e5b55', NULL, 1, 1, '2026-12-22 08:21:45.322466+05:30', NULL, '2026-12-11', NULL, NULL, '2026-12-11 13:15:00+05:30', NULL, NULL, 'Takeaway', NULL, NULL, 2, NULL, NULL, NULL, NULL, NULL, NULL),
	(2, NULL, 'Completed', 2, '2026-12-11 20:30:00+05:30', '679bf832-d1e0-4280-9158-13546f946aac', NULL, 1, 1, '2026-12-22 08:21:45.534501+05:30', NULL, '2026-12-11', NULL, NULL, '2026-12-11 20:35:00+05:30', NULL, NULL, 'Takeaway', NULL, NULL, 2, NULL, NULL, NULL, NULL, NULL, NULL),
	(3, NULL, 'Completed', 3, '2026-12-12 03:30:00+05:30', '0c6a1351-6620-4e63-90d4-9df8a6b59db7', NULL, 1, 1, '2026-12-22 08:21:45.619644+05:30', NULL, '2026-12-11', NULL, NULL, '2026-12-12 03:35:00+05:30', NULL, NULL, 'Takeaway', NULL, NULL, 2, NULL, NULL, NULL, NULL, NULL, NULL),
	(4, NULL, 'Completed', 4, '2026-12-12 04:15:00+05:30', 'b98b192b-38bc-4fd1-85ed-0b70a9dd969f', NULL, 1, 1, '2026-12-22 08:21:45.69585+05:30', NULL, '2026-12-12', NULL, NULL, '2026-12-12 04:20:00+05:30', NULL, NULL, 'Takeaway', NULL, NULL, 2, NULL, NULL, NULL, NULL, NULL, NULL),
	(5, NULL, 'Completed', 5, '2026-12-12 13:00:00+05:30', '7b040a97-bade-458e-afb5-ab7114b3fc28', NULL, 1, 1, '2026-12-22 08:21:45.759919+05:30', NULL, '2026-12-12', NULL, NULL, '2026-12-12 13:05:00+05:30', NULL, NULL, 'Takeaway', NULL, NULL, 2, NULL, NULL, NULL, NULL, NULL, NULL),
	(6, NULL, 'Received', 6, '2026-12-12 21:00:00+05:30', '52dea302-f2d6-47ba-b322-6b1df9d443b6', NULL, 1, 1, NULL, NULL, '2026-12-12', NULL, NULL, NULL, NULL, NULL, 'Takeaway', NULL, NULL, 1, NULL, NULL, NULL, NULL, NULL, NULL),
	(7, NULL, 'Cancelled', 7, '2026-12-12 19:00:00+05:30', '0bf40ced-eb01-40ab-8bd7-8531fd73170b', NULL, 1, 1, '2026-12-22 08:21:46.085192+05:30', NULL, '2026-12-12', 'Guest changed mind', '2026-12-22 08:21:46.084773+05:30', NULL, NULL, NULL, 'Takeaway', NULL, NULL, 2, NULL, NULL, NULL, NULL, NULL, NULL),
	(8, NULL, 'Completed', 1, '2026-12-11 12:00:00+05:30', '84d777f1-fc52-4814-ac64-dd3d1f7dd69c', NULL, 2, 1, '2026-12-22 08:21:46.18102+05:30', NULL, '2026-12-11', NULL, NULL, '2026-12-11 12:05:00+05:30', NULL, NULL, 'Takeaway', NULL, NULL, 2, NULL, NULL, NULL, NULL, NULL, NULL),
	(9, NULL, 'Completed', 1, '2026-12-11 12:00:00+05:30', '94896321-d79a-413b-b6b8-cf535a549a6a', NULL, 3, 2, '2026-12-22 08:21:46.267089+05:30', NULL, '2026-12-11', NULL, NULL, '2026-12-11 12:05:00+05:30', NULL, NULL, 'Takeaway', NULL, NULL, 2, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO billing."Bills" ("Id", "KitchenOrderId", "InvoiceNumber", "FinancialYear", "Sequence", "BusinessDate", "IssuedAt", "TaxMode", "PricesIncludeTax", "ItemsTotal", "Discount", "TaxableValue", "Cgst", "Sgst", "RoundOff", "Total", "Status", "VoidReason", "VoidedAt", "OrderLabel", "TokenNumber", "CustomerName", "CustomerPhone", "RestaurantName", "OutletName", "Address", "Phone", "Gstin", "Fssai", "Footer", "PrintCount", "Version", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy", "PaidAt", "CreditedAt", "VoidApprovedBy", "BuyerAddress", "BuyerGstin", "OutsideGst", "SpecifiedPremises", "CashierName", "WaiterName", "PointsBalance", "PointsEarned", "Header", "DeliveryAddress", "DeliveryCharge", "PackingCharge", "ComplimentaryReason", "ComplimentaryValue", "BuyOneGetOne", "BuyOneGetOneValue", "DiscountCategoryId", "DiscountCategoryName", "DiscountCategoryPercent", "DiscountReason", "CouponCode", "CouponId", "CouponUseCounted", "CustomerGroupName", "CustomerGroupPercent", "DueAmount", "DueApprovedBy", "DueAt", "DueBy", "DueCustomerId", "Guests") VALUES
	(1, 1, 'INV/26-27/000001', 2026, 1, '2026-12-11', '2026-12-11 13:10:00+05:30', 'Regular', false, 420.00, 0.00, 420.00, 11.80, 11.80, 0.40, 444.00, 'Paid', NULL, NULL, 'Takeaway', 1, NULL, NULL, 'My Restaurant', 'Main', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, 0, 2, 1, 1, '2026-12-22 08:21:44.556396+05:30', '2026-12-22 08:21:45.188027+05:30', NULL, NULL, '2026-12-11 13:15:00+05:30', NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, NULL, NULL, 0.00, 0.00, NULL, 0.00, true, 0.00, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
	(2, 2, 'INV/26-27/000002', 2026, 2, '2026-12-11', '2026-12-11 20:30:00+05:30', 'Regular', false, 560.00, 56.00, 504.00, 12.60, 12.60, -0.20, 529.00, 'Paid', NULL, NULL, 'Takeaway', 2, NULL, NULL, 'My Restaurant', 'Main', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, 0, 3, 1, 1, '2026-12-22 08:21:45.474767+05:30', '2026-12-22 08:21:45.518176+05:30', NULL, NULL, '2026-12-11 20:35:00+05:30', NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, NULL, NULL, 0.00, 0.00, NULL, 0.00, true, 0.00, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
	(4, 4, 'INV/26-27/000004', 2026, 4, '2026-12-12', '2026-12-12 04:15:00+05:30', 'Regular', false, 120.00, 0.00, 120.00, 3.00, 3.00, 0.00, 126.00, 'Paid', NULL, NULL, 'Takeaway', 4, NULL, NULL, 'My Restaurant', 'Main', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, 0, 2, 1, 1, '2026-12-22 08:21:45.665515+05:30', '2026-12-22 08:21:45.680455+05:30', NULL, NULL, '2026-12-12 04:20:00+05:30', NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, NULL, NULL, 0.00, 0.00, NULL, 0.00, true, 0.00, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
	(5, 5, 'INV/26-27/000005', 2026, 5, '2026-12-12', '2026-12-12 13:00:00+05:30', 'Regular', false, 440.00, 40.00, 400.00, 10.00, 10.00, 0.00, 420.00, 'Paid', NULL, NULL, 'Takeaway', 5, NULL, NULL, 'My Restaurant', 'Main', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, 0, 2, 1, 1, '2026-12-22 08:21:45.731943+05:30', '2026-12-22 08:21:45.746382+05:30', NULL, NULL, '2026-12-12 13:05:00+05:30', NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, NULL, NULL, 0.00, 0.00, NULL, 0.00, true, 0.00, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
	(6, 6, 'INV/26-27/000006', 2026, 6, '2026-12-12', '2026-12-12 21:00:00+05:30', 'Regular', false, 440.00, 0.00, 440.00, 13.60, 13.60, -0.20, 467.00, 'Void', 'Guest left', '2026-12-22 08:21:45.82802+05:30', 'Takeaway', 6, NULL, NULL, 'My Restaurant', 'Main', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, 0, 2, 1, 1, '2026-12-22 08:21:45.792019+05:30', '2026-12-22 08:21:45.84563+05:30', NULL, NULL, NULL, NULL, 'test@pos.local', NULL, NULL, false, false, NULL, NULL, NULL, NULL, NULL, NULL, 0.00, 0.00, NULL, 0.00, true, 0.00, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
	(3, 3, 'INV/26-27/000003', 2026, 3, '2026-12-11', '2026-12-12 03:30:00+05:30', 'Regular', false, 200.00, 0.00, 200.00, 5.00, 5.00, 0.00, 210.00, 'Paid', NULL, NULL, 'Takeaway', 3, NULL, NULL, 'My Restaurant', 'Main', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, 0, 3, 1, 1, '2026-12-22 08:21:45.569024+05:30', '2026-12-22 08:21:45.99118+05:30', NULL, NULL, '2026-12-12 03:35:00+05:30', '2026-12-12 14:00:00+05:30', NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, NULL, NULL, 0.00, 0.00, NULL, 0.00, true, 0.00, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
	(7, 8, 'INV/26-27/000001', 2026, 1, '2026-12-11', '2026-12-11 12:00:00+05:30', 'Regular', false, 2000.00, 0.00, 2000.00, 50.00, 50.00, 0.00, 2100.00, 'Paid', NULL, NULL, 'Takeaway', 1, NULL, NULL, 'My Restaurant', 'Second Outlet', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, 0, 2, 1, 2, '2026-12-22 08:21:46.136374+05:30', '2026-12-22 08:21:46.161069+05:30', NULL, NULL, '2026-12-11 12:05:00+05:30', NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, NULL, NULL, 0.00, 0.00, NULL, 0.00, true, 0.00, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
	(8, 9, 'INV/26-27/000001', 2026, 1, '2026-12-11', '2026-12-11 12:00:00+05:30', 'Regular', false, 1050.00, 0.00, 1050.00, 26.25, 26.25, 0.50, 1103.00, 'Paid', NULL, NULL, 'Takeaway', 1, NULL, NULL, 'Other Business', 'Other Business Main', NULL, NULL, '24ABCDE1234F1Z5', NULL, NULL, 0, 2, 2, 3, '2026-12-22 08:21:46.230018+05:30', '2026-12-22 08:21:46.250523+05:30', NULL, NULL, '2026-12-11 12:05:00+05:30', NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, NULL, NULL, 0.00, 0.00, NULL, 0.00, true, 0.00, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO billing."BillLines" ("Id", "TenantId", "BillId", "ItemName", "Quantity", "UnitPrice", "TaxRate", "Amount", "Discount", "TaxableValue", "Cgst", "Sgst", "Options", "ChargeKind", "Complimentary", "OfferDiscount") VALUES
	(1, 1, 1, 'Paneer Tikka', 2, 200.00, 5.00, 400.00, 0.00, 400.00, 10.00, 10.00, NULL, NULL, false, 0.00),
	(2, 1, 1, 'Mineral Water', 1, 20.00, 18.00, 20.00, 0.00, 20.00, 1.80, 1.80, NULL, NULL, false, 0.00),
	(3, 1, 2, 'Masala Dosa', 3, 120.00, 5.00, 360.00, 36.00, 324.00, 8.10, 8.10, NULL, NULL, false, 0.00),
	(4, 1, 2, 'Kaju Katli (250 g)', 1, 200.00, 5.00, 200.00, 20.00, 180.00, 4.50, 4.50, NULL, NULL, false, 0.00),
	(5, 1, 3, 'Paneer Tikka', 1, 200.00, 5.00, 200.00, 0.00, 200.00, 5.00, 5.00, NULL, NULL, false, 0.00),
	(6, 1, 4, 'Masala Dosa', 1, 120.00, 5.00, 120.00, 0.00, 120.00, 3.00, 3.00, NULL, NULL, false, 0.00),
	(7, 1, 5, 'Paneer Tikka', 1, 200.00, 5.00, 200.00, 18.18, 181.82, 4.55, 4.55, NULL, NULL, false, 0.00),
	(8, 1, 5, 'Masala Dosa', 2, 120.00, 5.00, 240.00, 21.82, 218.18, 5.45, 5.45, NULL, NULL, false, 0.00),
	(9, 1, 6, 'Kaju Katli (500 g)', 1, 400.00, 5.00, 400.00, 0.00, 400.00, 10.00, 10.00, NULL, NULL, false, 0.00),
	(10, 1, 6, 'Mineral Water', 2, 20.00, 18.00, 40.00, 0.00, 40.00, 3.60, 3.60, NULL, NULL, false, 0.00),
	(11, 1, 7, 'Paneer Tikka', 10, 200.00, 5.00, 2000.00, 0.00, 2000.00, 50.00, 50.00, NULL, NULL, false, 0.00),
	(12, 2, 8, 'Masala Dosa', 7, 150.00, 5.00, 1050.00, 0.00, 1050.00, 26.25, 26.25, NULL, NULL, false, 0.00);
INSERT INTO billing."BillPayments" ("Id", "TenantId", "BillId", "Method", "Amount", "Tendered", "Change", "Reference", "ReceivedAt", "ReceivedBy") VALUES
	(1, 1, 1, 'Cash', 444.00, NULL, NULL, NULL, '2026-12-11 13:15:00+05:30', NULL),
	(2, 1, 2, 'Upi', 300.00, NULL, NULL, NULL, '2026-12-11 20:35:00+05:30', NULL),
	(3, 1, 2, 'Cash', 229.00, NULL, NULL, NULL, '2026-12-11 20:35:00+05:30', NULL),
	(4, 1, 3, 'Upi', 210.00, NULL, NULL, NULL, '2026-12-12 03:35:00+05:30', NULL),
	(5, 1, 4, 'Upi', 126.00, NULL, NULL, NULL, '2026-12-12 04:20:00+05:30', NULL),
	(6, 1, 5, 'Cash', 420.00, NULL, NULL, NULL, '2026-12-12 13:05:00+05:30', NULL),
	(7, 1, 7, 'Cash', 2100.00, NULL, NULL, NULL, '2026-12-11 12:05:00+05:30', NULL),
	(8, 2, 8, 'Cash', 1103.00, NULL, NULL, NULL, '2026-12-11 12:05:00+05:30', NULL);
INSERT INTO billing."CreditNoteCounters" ("TenantId", "OutletId", "FinancialYear", "LastNumber") VALUES
	(1, 1, 2026, 1);
INSERT INTO billing."CreditNotes" ("Id", "BillId", "Number", "FinancialYear", "Sequence", "BusinessDate", "IssuedAt", "Reason", "TaxableValue", "Cgst", "Sgst", "RoundOff", "Total", "RefundMethod", "RefundAmount", "ApprovedBy", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 3, 'CN/26-27/0000001', 2026, 1, '2026-12-12', '2026-12-12 14:00:00+05:30', 'Wrong dish', 200.00, 5.00, 5.00, 0.00, 210.00, 'Upi', 210.00, 'test@pos.local', 1, 1, '2026-12-22 08:21:45.924419+05:30', NULL, NULL, NULL);
INSERT INTO menu."MenuCategories" ("Id", "Name", "SortOrder", "IsActive", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy", "AvailableFrom", "AvailableTo", "CloudId") VALUES
	(1, 'Mains', 1, true, 1, 1, '2026-12-22 08:21:39.647999+05:30', NULL, NULL, NULL, NULL, NULL, NULL),
	(2, 'Sides', 2, true, 1, 1, '2026-12-22 08:21:39.648035+05:30', NULL, NULL, NULL, NULL, NULL, NULL),
	(3, 'Drinks', 3, true, 1, 1, '2026-12-22 08:21:39.648035+05:30', NULL, NULL, NULL, NULL, NULL, NULL),
	(4, 'Starters', 1, true, 1, 1, '2026-12-22 08:21:42.273387+05:30', NULL, NULL, NULL, NULL, NULL, NULL),
	(5, 'South Indian', 2, true, 1, 1, '2026-12-22 08:21:42.273388+05:30', NULL, NULL, NULL, NULL, NULL, NULL),
	(6, 'Drinks', 3, true, 1, 1, '2026-12-22 08:21:42.273388+05:30', NULL, NULL, NULL, NULL, NULL, NULL),
	(7, 'Sweets', 4, true, 1, 1, '2026-12-22 08:21:42.273388+05:30', NULL, NULL, NULL, NULL, NULL, NULL),
	(8, 'South Indian', 1, true, 2, 3, '2026-12-22 08:21:42.347696+05:30', NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO menu."MenuItems" ("Id", "Name", "Price", "Category", "CreatedAt", "CreatedBy", "OutletId", "TenantId", "UpdatedAt", "UpdatedBy", "CategoryId", "Description", "IsAvailable", "IsDeleted", "IsVeg", "SortOrder", "TaxRate", "StationId", "CloudId", "SellUnit", "IsFavorite", "ShortCode", "OutsideGst", "IsOpenItem", "BuyOneGetOne", "Kind") VALUES
	(1, 'Classic Burger', 6.00, 'Mains', '2026-12-22 08:21:39.907702+05:30', NULL, 1, 1, NULL, NULL, 1, NULL, true, false, false, 1, 5.00, NULL, NULL, 'piece', false, NULL, false, false, false, 'menu'),
	(2, 'Caesar Salad', 5.00, 'Mains', '2026-12-22 08:21:39.907832+05:30', NULL, 1, 1, NULL, NULL, 1, NULL, true, false, true, 2, 5.00, NULL, NULL, 'piece', false, NULL, false, false, false, 'menu'),
	(3, 'Fries', 3.00, 'Sides', '2026-12-22 08:21:39.907833+05:30', NULL, 1, 1, NULL, NULL, 2, NULL, true, false, true, 1, 5.00, NULL, NULL, 'piece', false, NULL, false, false, false, 'menu'),
	(4, 'Coke', 2.00, 'Drinks', '2026-12-22 08:21:39.907833+05:30', NULL, 1, 1, NULL, NULL, 3, NULL, true, false, true, 1, 5.00, NULL, NULL, 'piece', false, NULL, false, false, false, 'menu'),
	(5, 'Paneer Tikka', 200.00, 'Starters', '2026-12-22 08:21:42.276981+05:30', NULL, 1, 1, NULL, NULL, 4, NULL, true, false, true, 0, 5.00, NULL, NULL, 'piece', false, NULL, false, false, false, 'menu'),
	(6, 'Masala Dosa', 120.00, 'South Indian', '2026-12-22 08:21:42.277073+05:30', NULL, 1, 1, NULL, NULL, 5, NULL, true, false, true, 0, 5.00, NULL, NULL, 'piece', false, NULL, false, false, false, 'menu'),
	(7, 'Mineral Water', 20.00, 'Drinks', '2026-12-22 08:21:42.277074+05:30', NULL, 1, 1, NULL, NULL, 6, NULL, true, false, true, 0, 18.00, NULL, NULL, 'piece', false, NULL, false, false, false, 'menu'),
	(8, 'Kaju Katli', 800.00, 'Sweets', '2026-12-22 08:21:42.277074+05:30', NULL, 1, 1, NULL, NULL, 7, NULL, true, false, true, 0, 5.00, NULL, NULL, 'kg', false, NULL, false, false, false, 'menu'),
	(9, 'Masala Dosa', 150.00, 'South Indian', '2026-12-22 08:21:42.3526+05:30', NULL, 3, 2, NULL, NULL, 8, NULL, true, false, true, 0, 5.00, NULL, NULL, 'piece', false, NULL, false, false, false, 'menu');
INSERT INTO restaurant."OrderCounters" ("TenantId", "OutletId", "BusinessDate", "LastToken") VALUES
	(1, 1, '2026-12-22', 7),
	(1, 2, '2026-12-22', 1),
	(2, 3, '2026-12-22', 1);
INSERT INTO restaurant."OrderItems" ("Id", "KitchenOrderId", "MenuItemId", "ItemName", "UnitPrice", "Quantity", "TenantId", "Note", "AddOnIds", "Options", "VariantId", "StationId", "StationName", "Round", "Includes", "Measure", "ChoiceIds", "IsOpenItem", "Complimentary") VALUES
	(1, 1, 5, 'Paneer Tikka', 200.00, 2, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false),
	(2, 1, 7, 'Mineral Water', 20.00, 1, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false),
	(3, 2, 6, 'Masala Dosa', 120.00, 3, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false),
	(4, 2, 8, 'Kaju Katli (250 g)', 200.00, 1, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, 0.250, NULL, false, false),
	(5, 3, 5, 'Paneer Tikka', 200.00, 1, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false),
	(6, 4, 6, 'Masala Dosa', 120.00, 1, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false),
	(7, 5, 5, 'Paneer Tikka', 200.00, 1, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false),
	(8, 5, 6, 'Masala Dosa', 120.00, 2, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false),
	(9, 6, 8, 'Kaju Katli (500 g)', 400.00, 1, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, 0.500, NULL, false, false),
	(10, 6, 7, 'Mineral Water', 20.00, 2, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false),
	(11, 7, 5, 'Paneer Tikka', 200.00, 5, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false),
	(12, 8, 5, 'Paneer Tikka', 200.00, 10, 1, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false),
	(13, 9, 9, 'Masala Dosa', 150.00, 7, 2, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL, false, false);
INSERT INTO retail."RetailProducts" ("Id", "Name", "LocalName", "ShortCode", "Hsn", "GstRate", "Mrp", "SellingPrice", "CostPrice", "Unit", "IsActive", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy", "ReorderLevel") VALUES
	(2, 'Book Biscuit', NULL, NULL, '1905', 18.00, 30.00, 29.50, 20.00, 'pack', true, 1, 1, '2026-12-22 08:21:46.42654+05:30', '2026-12-22 08:21:46.844039+05:30', NULL, NULL, NULL),
	(3, 'Book Soap', NULL, NULL, '3401', 5.00, 42.00, 42.00, 30.00, 'piece', true, 1, 1, '2026-12-22 08:21:46.433488+05:30', '2026-12-22 08:21:46.844039+05:30', NULL, NULL, NULL),
	(4, 'Book Oil', NULL, NULL, '1508', 5.00, 160.00, 157.50, 130.00, 'pack', true, 1, 1, '2026-12-22 08:21:46.438554+05:30', '2026-12-22 08:21:46.921191+05:30', NULL, NULL, NULL),
	(5, 'Book Milk', NULL, NULL, '0401', 0.00, 33.00, 33.00, 30.00, 'pack', true, 1, 1, '2026-12-22 08:21:46.444035+05:30', '2026-12-22 08:21:46.921191+05:30', NULL, NULL, NULL),
	(1, 'Book Rice', NULL, NULL, '1006', 5.00, 90.00, 84.00, 62.50, 'kg', true, 1, 1, '2026-12-22 08:21:46.305209+05:30', '2026-12-22 08:21:46.937852+05:30', NULL, NULL, NULL);
INSERT INTO retail."RetailCustomers" ("Id", "Name", "Phone", "CreditLimit", "IsActive", "Note", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 'Ramesh Patel', NULL, 1000.00, true, NULL, 1, 1, '2026-12-22 08:21:46.653785+05:30', NULL, NULL, NULL);
INSERT INTO retail."RetailDiscounts" ("Id", "Name", "Percent", "MaxAmount", "IsActive", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 'Member', 10.00, NULL, true, 1, 1, '2026-12-22 08:21:46.588983+05:30', '2026-12-22 08:21:46.589554+05:30', NULL, NULL);
INSERT INTO retail."RetailSales" ("Id", "Number", "Status", "HoldName", "MrpTotal", "Gross", "DiscountName", "Discount", "RoundOff", "Total", "Saving", "Cash", "Upi", "Change", "PaidAt", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy", "Khata", "RetailCustomerId", "RetailDiscountId", "BillNo", "FinancialYear") VALUES
	(1, 1, 'paid', NULL, 285.00, 269.00, NULL, 0.00, 0.00, 269.00, 16.00, 500.00, 0.00, 231.00, '2026-12-11 10:00:00+05:30', 1, 1, '2026-12-11 10:00:00+05:30', '2026-12-22 08:21:47.042679+05:30', NULL, NULL, 0.00, NULL, NULL, 'INV/26-27/1', 2026),
	(2, 2, 'paid', NULL, 352.00, 307.50, 'Member', 30.75, 0.25, 277.00, 75.00, 0.00, 277.00, 0.00, '2026-12-11 18:00:00+05:30', 1, 1, '2026-12-11 18:00:00+05:30', '2026-12-22 08:21:47.185866+05:30', NULL, NULL, 0.00, NULL, 1, 'INV/26-27/2', 2026),
	(3, 3, 'paid', NULL, 120.00, 113.50, NULL, 0.00, 0.50, 114.00, 6.00, 0.00, 0.00, 0.00, '2026-12-12 02:30:00+05:30', 1, 1, '2026-12-12 02:30:00+05:30', '2026-12-22 08:21:47.205453+05:30', NULL, NULL, 114.00, 1, NULL, 'INV/26-27/3', 2026),
	(4, 4, 'paid', NULL, 362.00, 357.00, NULL, 0.00, 0.00, 357.00, 5.00, 157.00, 200.00, 0.00, '2026-12-12 11:00:00+05:30', 1, 1, '2026-12-12 11:00:00+05:30', '2026-12-22 08:21:47.28513+05:30', NULL, NULL, 0.00, NULL, NULL, 'INV/26-27/4', 2026),
	(5, 5, 'paid', NULL, 582.00, 552.00, NULL, 0.00, 0.00, 552.00, 30.00, 200.00, 0.00, 0.00, '2026-12-12 19:00:00+05:30', 1, 1, '2026-12-12 19:00:00+05:30', '2026-12-22 08:21:47.301275+05:30', NULL, NULL, 352.00, 1, NULL, 'INV/26-27/5', 2026),
	(6, NULL, 'held', 'Held bill 1', 90.00, 84.00, NULL, 0.00, 0.00, 84.00, 6.00, 0.00, 0.00, 0.00, NULL, 1, 1, '2026-12-22 08:21:47.324659+05:30', '2026-12-22 08:21:47.325607+05:30', NULL, NULL, 0.00, NULL, NULL, NULL, NULL),
	(7, 1, 'paid', NULL, 900.00, 840.00, NULL, 0.00, 0.00, 840.00, 60.00, 840.00, 0.00, 0.00, '2026-12-11 12:00:00+05:30', 1, 4, '2026-12-11 12:00:00+05:30', '2026-12-22 08:21:47.36048+05:30', NULL, NULL, 0.00, NULL, NULL, 'INV/26-27/1', 2026);
INSERT INTO retail."RetailKhataEntries" ("Id", "RetailCustomerId", "Kind", "Amount", "Mode", "RetailSaleId", "Note", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 1, 'bill', 114.00, NULL, 3, NULL, 1, 1, '2026-12-12 02:30:00+05:30', NULL, NULL, NULL),
	(2, 1, 'bill', 352.00, NULL, 5, NULL, 1, 1, '2026-12-12 19:00:00+05:30', NULL, NULL, NULL),
	(3, 1, 'return', 84.00, NULL, 5, 'Return on bill 5', 1, 1, '2026-12-22 08:21:47.566371+05:30', NULL, NULL, NULL),
	(4, 1, 'payment', 100.00, 'cash', NULL, NULL, 1, 1, '2026-12-12 17:00:00+05:30', NULL, NULL, NULL),
	(5, 1, 'payment', 50.00, 'upi', NULL, NULL, 1, 1, '2026-12-12 20:30:00+05:30', NULL, NULL, NULL);
INSERT INTO retail."RetailOffers" ("Id", "Name", "Kind", "RetailProductId", "Buy", "Free", "Price", "IsActive", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 'Soap 2+1', 'buyget', 3, 2, 1, NULL, true, 1, 1, '2026-12-22 08:21:46.48403+05:30', '2026-12-22 08:21:46.485151+05:30', NULL, NULL);
INSERT INTO retail."RetailPurchases" ("Id", "Supplier", "SupplierKey", "BillNo", "BillDate", "Note", "Total", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 'Shree Traders', 'shree traders', 'ST-101', '2026-12-11 05:30:00+05:30', NULL, 4700.00, 1, 1, '2026-12-22 08:21:46.743245+05:30', NULL, NULL, NULL),
	(2, 'Jay Oil', 'jay oil', 'JO-7', '2026-12-11 05:30:00+05:30', NULL, 2160.00, 1, 1, '2026-12-22 08:21:46.920366+05:30', NULL, NULL, NULL),
	(3, 'Shree Traders', 'shree traders', 'ST-118', '2026-12-12 05:30:00+05:30', NULL, 625.00, 1, 1, '2026-12-22 08:21:46.936053+05:30', NULL, NULL, NULL);
INSERT INTO retail."RetailPurchaseLines" ("Id", "RetailPurchaseId", "RetailProductId", "Quantity", "CostPrice", "Mrp", "LineTotal", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 1, 1, 50.000, 60.00, NULL, 3000.00, 1, 1, '2026-12-22 08:21:46.743439+05:30', NULL, NULL, NULL),
	(2, 1, 2, 40.000, 20.00, NULL, 800.00, 1, 1, '2026-12-22 08:21:46.815421+05:30', NULL, NULL, NULL),
	(3, 1, 3, 30.000, 30.00, NULL, 900.00, 1, 1, '2026-12-22 08:21:46.815599+05:30', NULL, NULL, NULL),
	(4, 2, 4, 12.000, 130.00, NULL, 1560.00, 1, 1, '2026-12-22 08:21:46.920372+05:30', NULL, NULL, NULL),
	(5, 2, 5, 20.000, 30.00, NULL, 600.00, 1, 1, '2026-12-22 08:21:46.920824+05:30', NULL, NULL, NULL),
	(6, 3, 1, 10.000, 62.50, NULL, 625.00, 1, 1, '2026-12-22 08:21:46.936058+05:30', NULL, NULL, NULL);
INSERT INTO retail."RetailReturns" ("Id", "RetailSaleId", "SaleNumber", "Amount", "Refund", "Reason", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 2, 2, 25.20, 'upi', 'Wrong item', 1, 1, '2026-12-12 12:00:00+05:30', NULL, NULL, NULL),
	(2, 5, 5, 84.00, 'khata', 'Wrong item', 1, 1, '2026-12-12 20:00:00+05:30', NULL, NULL, NULL);
INSERT INTO retail."RetailReturnLines" ("Id", "RetailReturnId", "Position", "RetailProductId", "Name", "Unit", "Quantity", "Amount", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 1, 1, 3, 'Book Soap', 'piece', 1.000, 25.20, 1, 1, '2026-12-22 08:21:47.462925+05:30', NULL, NULL, NULL),
	(2, 2, 1, 1, 'Book Rice', 'kg', 1.000, 84.00, 1, 1, '2026-12-22 08:21:47.56377+05:30', NULL, NULL, NULL);
INSERT INTO retail."RetailSaleLines" ("Id", "RetailSaleId", "RetailProductId", "Position", "Name", "LocalName", "Hsn", "GstRate", "Unit", "Quantity", "Mrp", "Price", "Total", "Taxable", "Tax", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy", "OfferName", "OfferSaving") VALUES
	(1, 1, 1, 1, 'Book Rice', NULL, '1006', 5.00, 'kg', 2.500, 90.00, 84.00, 210.00, 200.00, 10.00, 1, 1, '2026-12-22 08:21:47.042096+05:30', NULL, NULL, NULL, NULL, 0.00),
	(2, 1, 2, 2, 'Book Biscuit', NULL, '1905', 18.00, 'pack', 2.000, 30.00, 29.50, 59.00, 50.00, 9.00, 1, 1, '2026-12-22 08:21:47.04231+05:30', NULL, NULL, NULL, NULL, 0.00),
	(3, 2, 3, 1, 'Book Soap', NULL, '3401', 5.00, 'piece', 3.000, 42.00, 42.00, 84.00, 72.00, 3.60, 1, 1, '2026-12-22 08:21:47.185842+05:30', NULL, NULL, NULL, 'Soap 2+1', 42.00),
	(4, 2, 4, 2, 'Book Oil', NULL, '1508', 5.00, 'pack', 1.000, 160.00, 157.50, 157.50, 135.00, 6.75, 1, 1, '2026-12-22 08:21:47.185857+05:30', NULL, NULL, NULL, NULL, 0.00),
	(5, 2, 5, 3, 'Book Milk', NULL, '0401', 0.00, 'pack', 2.000, 33.00, 33.00, 66.00, 59.40, 0.00, 1, 1, '2026-12-22 08:21:47.185859+05:30', NULL, NULL, NULL, NULL, 0.00),
	(6, 3, 1, 1, 'Book Rice', NULL, '1006', 5.00, 'kg', 1.000, 90.00, 84.00, 84.00, 80.00, 4.00, 1, 1, '2026-12-22 08:21:47.205444+05:30', NULL, NULL, NULL, NULL, 0.00),
	(7, 3, 2, 2, 'Book Biscuit', NULL, '1905', 18.00, 'pack', 1.000, 30.00, 29.50, 29.50, 25.00, 4.50, 1, 1, '2026-12-22 08:21:47.205448+05:30', NULL, NULL, NULL, NULL, 0.00),
	(8, 4, 4, 1, 'Book Oil', NULL, '1508', 5.00, 'pack', 2.000, 160.00, 157.50, 315.00, 300.00, 15.00, 1, 1, '2026-12-22 08:21:47.285121+05:30', NULL, NULL, NULL, NULL, 0.00),
	(9, 4, 3, 2, 'Book Soap', NULL, '3401', 5.00, 'piece', 1.000, 42.00, 42.00, 42.00, 40.00, 2.00, 1, 1, '2026-12-22 08:21:47.285125+05:30', NULL, NULL, NULL, NULL, 0.00),
	(10, 5, 1, 1, 'Book Rice', NULL, '1006', 5.00, 'kg', 5.000, 90.00, 84.00, 420.00, 400.00, 20.00, 1, 1, '2026-12-22 08:21:47.301265+05:30', NULL, NULL, NULL, NULL, 0.00),
	(11, 5, 5, 2, 'Book Milk', NULL, '0401', 0.00, 'pack', 4.000, 33.00, 33.00, 132.00, 132.00, 0.00, 1, 1, '2026-12-22 08:21:47.301269+05:30', NULL, NULL, NULL, NULL, 0.00),
	(12, 6, 1, 1, 'Book Rice', NULL, '1006', 5.00, 'kg', 1.000, 90.00, 84.00, 84.00, 80.00, 4.00, 1, 1, '2026-12-22 08:21:47.325598+05:30', NULL, NULL, NULL, NULL, 0.00),
	(13, 7, 1, 1, 'Book Rice', NULL, '1006', 5.00, 'kg', 10.000, 90.00, 84.00, 840.00, 800.00, 40.00, 1, 4, '2026-12-22 08:21:47.360471+05:30', NULL, NULL, NULL, NULL, 0.00);
INSERT INTO retail."RetailStockMoves" ("Id", "RetailProductId", "Kind", "Quantity", "RetailSaleId", "RetailPurchaseId", "Note", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 1, 'purchase', 50.000, NULL, 1, NULL, 1, 1, '2026-12-22 08:21:46.743592+05:30', NULL, NULL, NULL),
	(2, 2, 'purchase', 40.000, NULL, 1, NULL, 1, 1, '2026-12-22 08:21:46.815422+05:30', NULL, NULL, NULL),
	(3, 3, 'purchase', 30.000, NULL, 1, NULL, 1, 1, '2026-12-22 08:21:46.8156+05:30', NULL, NULL, NULL),
	(4, 4, 'purchase', 12.000, NULL, 2, NULL, 1, 1, '2026-12-22 08:21:46.920374+05:30', NULL, NULL, NULL),
	(5, 5, 'purchase', 20.000, NULL, 2, NULL, 1, 1, '2026-12-22 08:21:46.920824+05:30', NULL, NULL, NULL),
	(6, 1, 'purchase', 10.000, NULL, 3, NULL, 1, 1, '2026-12-22 08:21:46.936059+05:30', NULL, NULL, NULL),
	(7, 1, 'sale', -2.500, 1, NULL, NULL, 1, 1, '2026-12-11 10:00:00+05:30', NULL, NULL, NULL),
	(8, 2, 'sale', -2.000, 1, NULL, NULL, 1, 1, '2026-12-11 10:00:00+05:30', NULL, NULL, NULL),
	(9, 3, 'sale', -3.000, 2, NULL, NULL, 1, 1, '2026-12-11 18:00:00+05:30', NULL, NULL, NULL),
	(10, 4, 'sale', -1.000, 2, NULL, NULL, 1, 1, '2026-12-11 18:00:00+05:30', NULL, NULL, NULL),
	(11, 5, 'sale', -2.000, 2, NULL, NULL, 1, 1, '2026-12-11 18:00:00+05:30', NULL, NULL, NULL),
	(12, 1, 'sale', -1.000, 3, NULL, NULL, 1, 1, '2026-12-12 02:30:00+05:30', NULL, NULL, NULL),
	(13, 2, 'sale', -1.000, 3, NULL, NULL, 1, 1, '2026-12-12 02:30:00+05:30', NULL, NULL, NULL),
	(14, 4, 'sale', -2.000, 4, NULL, NULL, 1, 1, '2026-12-12 11:00:00+05:30', NULL, NULL, NULL),
	(15, 3, 'sale', -1.000, 4, NULL, NULL, 1, 1, '2026-12-12 11:00:00+05:30', NULL, NULL, NULL),
	(16, 1, 'sale', -5.000, 5, NULL, NULL, 1, 1, '2026-12-12 19:00:00+05:30', NULL, NULL, NULL),
	(17, 5, 'sale', -4.000, 5, NULL, NULL, 1, 1, '2026-12-12 19:00:00+05:30', NULL, NULL, NULL),
	(18, 1, 'sale', -10.000, 7, NULL, NULL, 1, 4, '2026-12-11 12:00:00+05:30', NULL, NULL, NULL),
	(19, 3, 'return', 1.000, 2, NULL, 'Bill 2: Wrong item', 1, 1, '2026-12-22 08:21:47.507676+05:30', NULL, NULL, NULL),
	(20, 1, 'return', 1.000, 5, NULL, 'Bill 5: Wrong item', 1, 1, '2026-12-22 08:21:47.574339+05:30', NULL, NULL, NULL),
	(21, 5, 'damage', -2.000, NULL, NULL, 'Leaked', 1, 1, '2026-12-22 08:21:47.665411+05:30', NULL, NULL, NULL),
	(22, 2, 'count', -1.000, NULL, NULL, 'Shelf count', 1, 1, '2026-12-22 08:21:47.716794+05:30', NULL, NULL, NULL);
INSERT INTO stock."StockItems" ("Id", "Name", "Unit", "Quantity", "LowLevel", "CostPerUnit", "IsDeleted", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(2, 'Kaju Katli', 'kg', 1.750, 0.000, 500.00, false, 1, 1, '2026-12-22 08:21:42.277433+05:30', '2026-12-22 08:21:45.534501+05:30', NULL, NULL),
	(1, 'Paneer', 'kg', 4.550, 0.000, 300.00, false, 1, 1, '2026-12-22 08:21:42.277335+05:30', '2026-12-22 08:21:45.99118+05:30', NULL, NULL);
INSERT INTO stock."RecipeLines" ("Id", "MenuItemId", "StockItemId", "Quantity", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 5, 1, 0.150, 1, 1, '2026-12-22 08:21:42.314655+05:30', NULL, NULL, NULL);
INSERT INTO stock."StockLinks" ("Id", "MenuItemId", "StockItemId", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy") VALUES
	(1, 8, 2, 1, 1, '2026-12-22 08:21:42.324624+05:30', NULL, NULL, NULL);
INSERT INTO stock."StockMoves" ("Id", "StockItemId", "Kind", "Change", "QuantityAfter", "Cost", "Note", "At", "By", "TenantId", "OutletId", "CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy", "Supplier", "KitchenOrderId", "Batch", "ExpiresOn", "Remaining") VALUES
	(1, 1, 'Used', -0.300, 4.700, NULL, 'Token 1', '2026-12-11 13:15:00+05:30', NULL, 1, 1, '2026-12-22 08:21:45.298109+05:30', NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL),
	(2, 2, 'Used', -0.250, 1.750, NULL, 'Token 2', '2026-12-11 20:35:00+05:30', NULL, 1, 1, '2026-12-22 08:21:45.534332+05:30', NULL, NULL, NULL, NULL, 2, NULL, NULL, NULL),
	(3, 1, 'Used', -0.150, 4.550, NULL, 'Token 3', '2026-12-12 03:35:00+05:30', NULL, 1, 1, '2026-12-22 08:21:45.619464+05:30', NULL, NULL, NULL, NULL, 3, NULL, NULL, NULL),
	(4, 1, 'Used', -0.150, 4.400, NULL, 'Token 5', '2026-12-12 13:05:00+05:30', NULL, 1, 1, '2026-12-22 08:21:45.759735+05:30', NULL, NULL, NULL, NULL, 5, NULL, NULL, NULL),
	(5, 1, 'Returned', 0.150, 4.550, NULL, 'Credit note, bill INV/26-27/000003', '2026-12-12 14:00:00+05:30', NULL, 1, 1, '2026-12-22 08:21:45.945421+05:30', NULL, NULL, NULL, NULL, 3, NULL, NULL, NULL);
SELECT pg_catalog.setval('billing."AdvanceOrders_Id_seq"', 1, false);
SELECT pg_catalog.setval('billing."AdvancePayments_Id_seq"', 1, false);
SELECT pg_catalog.setval('billing."BillLines_Id_seq"', 12, true);
SELECT pg_catalog.setval('billing."BillPayments_Id_seq"', 8, true);
SELECT pg_catalog.setval('billing."Bills_Id_seq"', 8, true);
SELECT pg_catalog.setval('billing."CashMovements_Id_seq"', 1, false);
SELECT pg_catalog.setval('billing."CashShifts_Id_seq"', 1, false);
SELECT pg_catalog.setval('billing."Coupons_Id_seq"', 1, false);
SELECT pg_catalog.setval('billing."CreditNotes_Id_seq"', 1, true);
SELECT pg_catalog.setval('billing."CustomerGroups_Id_seq"', 1, false);
SELECT pg_catalog.setval('billing."Expenses_Id_seq"', 1, false);
SELECT pg_catalog.setval('billing."GuestFeedbacks_Id_seq"', 1, false);
SELECT pg_catalog.setval('billing."Tips_Id_seq"', 1, false);
SELECT pg_catalog.setval('catalog."CatalogItems_Id_seq"', 1, false);
SELECT pg_catalog.setval('catalog."CatalogSuggestions_Id_seq"', 1, false);
SELECT pg_catalog.setval('core."AuditLogs_Id_seq"', 51, true);
SELECT pg_catalog.setval('core."IntegrationMessages_Id_seq"', 1, false);
SELECT pg_catalog.setval('core."Outlets_Id_seq"', 4, true);
SELECT pg_catalog.setval('core."SecurityEvents_Id_seq"', 1, false);
SELECT pg_catalog.setval('core."Tenants_Id_seq"', 2, true);
SELECT pg_catalog.setval('loyalty."Customers_Id_seq"', 1, false);
SELECT pg_catalog.setval('loyalty."LoyaltyMoves_Id_seq"', 1, false);
SELECT pg_catalog.setval('menu."AddOnChoiceSizePrices_Id_seq"', 1, false);
SELECT pg_catalog.setval('menu."AddOnChoices_Id_seq"', 1, false);
SELECT pg_catalog.setval('menu."AddOnGroups_Id_seq"', 1, false);
SELECT pg_catalog.setval('menu."ComboParts_Id_seq"', 1, false);
SELECT pg_catalog.setval('menu."ItemAddOns_Id_seq"', 1, false);
SELECT pg_catalog.setval('menu."ItemVariants_Id_seq"', 1, false);
SELECT pg_catalog.setval('menu."KitchenStations_Id_seq"', 1, false);
SELECT pg_catalog.setval('menu."MenuCards_Id_seq"', 1, false);
SELECT pg_catalog.setval('menu."MenuCategories_Id_seq"', 8, true);
SELECT pg_catalog.setval('menu."MenuItemAddOnGroups_Id_seq"', 1, false);
SELECT pg_catalog.setval('menu."MenuItems_Id_seq"', 9, true);
SELECT pg_catalog.setval('platform."ShopLicences_Id_seq"', 1, false);
SELECT pg_catalog.setval('platform."TenantPayments_Id_seq"', 1, false);
SELECT pg_catalog.setval('public."AspNetRoleClaims_Id_seq"', 1, false);
SELECT pg_catalog.setval('public."AspNetUserClaims_Id_seq"', 1, false);
SELECT pg_catalog.setval('restaurant."KitchenOrders_Id_seq"', 9, true);
SELECT pg_catalog.setval('restaurant."OrderItems_Id_seq"', 13, true);
SELECT pg_catalog.setval('restaurant."Reservations_Id_seq"', 1, false);
SELECT pg_catalog.setval('restaurant."RestaurantTables_Id_seq"', 10, true);
SELECT pg_catalog.setval('retail."RetailBarcodes_Id_seq"', 1, false);
SELECT pg_catalog.setval('retail."RetailCustomers_Id_seq"', 1, true);
SELECT pg_catalog.setval('retail."RetailDiscounts_Id_seq"', 1, true);
SELECT pg_catalog.setval('retail."RetailKhataEntries_Id_seq"', 5, true);
SELECT pg_catalog.setval('retail."RetailOffers_Id_seq"', 1, true);
SELECT pg_catalog.setval('retail."RetailProducts_Id_seq"', 5, true);
SELECT pg_catalog.setval('retail."RetailPurchaseLines_Id_seq"', 6, true);
SELECT pg_catalog.setval('retail."RetailPurchases_Id_seq"', 3, true);
SELECT pg_catalog.setval('retail."RetailReturnLines_Id_seq"', 2, true);
SELECT pg_catalog.setval('retail."RetailReturns_Id_seq"', 2, true);
SELECT pg_catalog.setval('retail."RetailSaleLines_Id_seq"', 13, true);
SELECT pg_catalog.setval('retail."RetailSales_Id_seq"', 7, true);
SELECT pg_catalog.setval('retail."RetailStockMoves_Id_seq"', 22, true);
SELECT pg_catalog.setval('stock."RecipeLines_Id_seq"', 1, true);
SELECT pg_catalog.setval('stock."StockItems_Id_seq"', 2, true);
SELECT pg_catalog.setval('stock."StockLinks_Id_seq"', 1, true);
SELECT pg_catalog.setval('stock."StockMoves_Id_seq"', 5, true);
