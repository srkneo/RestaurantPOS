using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using POSSystem.Data;
using POSSystem.Dtos;
using POSSystem.Hubs;
using POSSystem.Interfaces;
using POSSystem.Models;
using POSSystem.Platform;
using POSSystem.Services;

namespace POSSystem.Orders
{
    // Order API. Role rules for /api/orders are in AuthSetup.UsePosAuth:
    // POST (place, cancel, change items) = cashier, manager, admin; PUT (status) = kitchen, manager, admin.
    public static class OrderEndpoints
    {
        public static WebApplication MapOrderEndpoints(this WebApplication app)
        {
            app.MapGet("/api/tables", async (AppDbContext db) => Results.Ok(await TableBoard.Load(db)))
                .WithName("GetTables").WithSummary("List restaurant tables with free, occupied, billed or paid").RequireCapability(Capabilities.Tables);

            app.MapPost("/api/tables/{id:int}/clear", async (int id, AppDbContext db, IOrderService orders) =>
            {
                // TBL1d: paid, then the guests left before the kitchen marked the food served: the order is done
                // (completing it takes the stock once, as a payment after serving does).
                foreach (var orderId in await TableBoard.PaidOpenOrders(db, id))
                {
                    try { await orders.UpdateOrderStatus(orderId, OrderStatus.Completed); }
                    catch (InvalidOperationException) { }
                    catch (OrderConflictException) { }
                }
                return await TableBoard.Clear(db, id) is { } message ? Results.Conflict(new { message }) : Results.Ok();
            })
                .WithName("ClearTable").WithSummary("Customer left: the paid table is free again").RequireCapability(Capabilities.Tables);

            // DONE1 (Mahesh, 18 Dec 2026): from the bill window after payment, with or without printing the bill.
            app.MapPost("/api/orders/{id:int}/done", async (int id, AppDbContext db, IOrderService orders) =>
                await TableBoard.Done(db, orders, id) switch
                {
                    null => Results.Ok(new { done = true }),
                    "not-found" => Results.NotFound(),
                    var message => Results.Conflict(new { message })
                })
                .RequireAuthorization(p => p.RequireRole("cashier", "manager", "admin"))
                .WithName("OrderDone").WithSummary("A paid order is done: Customer left frees its table, or the order was handed over");

            app.MapGet("/api/orders", async (string? date, IOrderService orderService) =>
            {
                DateOnly? day = null;
                if (!string.IsNullOrWhiteSpace(date))
                {
                    if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
                        return Results.BadRequest(new { message = "Use date=YYYY-MM-DD." });
                    day = parsed;
                }
                var orders = await orderService.GetOrders(day);
                return Results.Ok(orders.Select(o => o.ToDto()));
            }).WithName("GetOrders").WithSummary("List orders of one business day (today by default)");

            // DLV1a: the newest delivery address for a mobile number in this business, so the POS can fill it in.
            app.MapGet("/api/orders/last-address", async (string? phone, AppDbContext db) =>
            {
                var mobile = DeliveryRules.Mobile(phone);
                if (mobile == null) return Results.BadRequest(new { message = DeliveryRules.NeedsMobile });
                var last = await db.KitchenOrders.AsNoTracking()
                    .Where(o => o.OrderType == OrderType.Delivery && o.CustomerPhone == mobile && o.DeliveryAddress != null)
                    .OrderByDescending(o => o.Id)
                    .Select(o => new { customerName = o.CustomerName, deliveryAddress = o.DeliveryAddress })
                    .FirstOrDefaultAsync();
                return last == null ? Results.NoContent() : Results.Ok(last);
            })
            .RequireAuthorization(p => p.RequireRole("admin", "manager", "cashier", "waiter"))
            .WithName("GetLastDeliveryAddress").WithSummary("Newest delivery address for a mobile number");

            app.MapGet("/api/orders/{id:int}", async (int id, IOrderService orderService) =>
            {
                var order = await orderService.GetOrder(id);
                return order == null ? Results.NotFound() : Results.Ok(order.ToDto());
            }).WithName("GetOrder").WithSummary("Get one order");

            app.MapPost("/api/orders", async (OrderRequest orderRequest, IOrderService orderService, ILogger<OrderService> logger, System.Security.Claims.ClaimsPrincipal user,
                POSSystem.Billing.ApprovalService approvals) =>
            {
                // OPEN1a: open items need a cashier, manager or owner (a cashier with a manager PIN).
                if (await OpenItems.Allow(user, orderRequest.Items, orderRequest.ApproverPin, approvals) is IResult refused) return refused;
                try
                {
                    orderRequest.TakenBy = user.FindFirst("display_name")?.Value;
                    var order = await orderService.CreateOrder(orderRequest);
                    logger.LogInformation("Order placed: OrderId={OrderId}, TokenNumber={TokenNumber}, Type={OrderType}", order.Id, order.TokenNumber, order.OrderType);
                    return Results.Ok(new { message = "Order placed", orderId = order.Id, tokenNumber = order.TokenNumber, version = order.Version });
                }
                catch (ArgumentException ex)
                {
                    return Results.BadRequest(new { message = ex.Message });
                }
            }).WithName("CreateOrder").WithSummary("Place a new order");

            app.MapPut("/api/orders/{id:int}/status", async (int id, StatusUpdateRequest statusRequest, IOrderService orderService, System.Security.Claims.ClaimsPrincipal user, ILogger<OrderService> logger) =>
            {
                try
                {
                    // Cooking steps belong to the kitchen; a cashier only says that the food is at the table or with the customer.
                    var cooks = user.IsInRole("kitchen") || user.IsInRole("manager") || user.IsInRole("admin");
                    if (!cooks && statusRequest.Status is not (OrderStatus.Served or OrderStatus.Completed)) return Results.StatusCode(StatusCodes.Status403Forbidden);
                    if (await orderService.GetOrder(id) == null) return Results.NotFound();
                    await orderService.UpdateOrderStatus(id, statusRequest.Status, statusRequest.Version);
                    logger.LogInformation("Order status updated: OrderId={OrderId}, NewStatus={NewStatus}", id, statusRequest.Status);
                    return Results.Ok();
                }
                catch (OrderConflictException ex)
                {
                    return Results.Conflict(new { message = ex.Message });
                }
                catch (InvalidOperationException ex)
                {
                    return Results.BadRequest(new { message = ex.Message });
                }
            }).WithName("UpdateOrderStatus").WithSummary("Change an order's status");

            app.MapPost("/api/orders/{id:int}/cancel", async (int id, CancelOrderRequest request, IOrderService orderService, ILogger<OrderService> logger) =>
                await Change(() => orderService.CancelOrder(id, request.Reason, request.Version), order =>
                {
                    logger.LogInformation("Order cancelled: OrderId={OrderId}, Reason={Reason}", order.Id, order.CancelReason);
                    return Results.Ok(order.ToDto());
                }))
                .WithName("CancelOrder").WithSummary("Cancel an order before cooking starts");

            app.MapPost("/api/orders/{id:int}/items", async (int id, UpdateOrderItemsRequest request, IOrderService orderService,
                System.Security.Claims.ClaimsPrincipal user, POSSystem.Billing.ApprovalService approvals) =>
                await OpenItems.Allow(user, request.Items, request.ApproverPin, approvals) is IResult refused ? refused
                    : await Change(() => orderService.UpdateOrderItems(id, request.Items, request.Version), order => Results.Ok(order.ToDto())))
                .WithName("UpdateOrderItems").WithSummary("Change the items of an order before cooking starts");

            app.MapPost("/api/orders/{id:int}/add-items", async (int id, UpdateOrderItemsRequest request, IOrderService orderService,
                System.Security.Claims.ClaimsPrincipal user, POSSystem.Billing.ApprovalService approvals) =>
                await OpenItems.Allow(user, request.Items, request.ApproverPin, approvals) is IResult refused ? refused
                    : await Change(() => orderService.AddItems(id, request.Items, request.Version), order => Results.Ok(order.ToDto())))
                .WithName("AddOrderRound").WithSummary("Add a new round of items to a table's open order");

            app.MapPost("/api/orders/{id:int}/move", async (int id, MoveTableRequest request, IOrderService orderService) =>
                await Change(() => orderService.MoveTable(id, request.TableId, request.Version), order => Results.Ok(order.ToDto())))
                .WithName("MoveOrderTable").WithSummary("Move an open dine-in order to a free table").RequireCapability(Capabilities.Tables);

            // MOVE1a: one KOT round or some items to another table (its open order, or a new order there).
            app.MapPost("/api/orders/{id:int}/move-items", async (int id, MoveItemsRequest request, IOrderService orderService) =>
            {
                POSSystem.Models.KitchenOrder? source = null;
                return await Change(async () =>
                {
                    var moved = await orderService.MoveItems(id, request);
                    source = moved.Source;
                    return moved.Target;
                }, target => Results.Ok(new { source = source!.ToDto(), target = target.ToDto() }));
            }).WithName("MoveOrderItems").WithSummary("Move a KOT round or some items of an order to another table").RequireCapability(Capabilities.Tables);

            app.MapPost("/api/orders/{id:int}/merge", async (int id, MergeOrderRequest request, IOrderService orderService) =>
                await Change(() => orderService.MergeInto(id, request.FromOrderId, request.Version, request.FromVersion), order => Results.Ok(order.ToDto())))
                .WithName("MergeOrders").WithSummary("Merge another open order (another table) into this one for one bill");

            app.MapPost("/api/orders/{id:int}/split", async (int id, SplitOrderRequest request, IOrderService orderService) =>
                await Change(() => orderService.Split(id, request.Lines, request.Version), order => Results.Ok(order.ToDto())))
                .WithName("SplitOrder").WithSummary("Move some items of an order to a new order with its own bill");

            // Mapped outside /api/orders because UsePosAuth blocks POST under /api/orders for kitchen staff.
            app.MapPost("/api/tokens/{orderId:int}/call", async (int orderId, AppDbContext db, IHubContext<OrderHub> hub) =>
            {
                var order = await db.KitchenOrders.FirstOrDefaultAsync(o => o.Id == orderId && o.OutletId == db.CurrentOutletId);
                if (order == null) return Results.NotFound();
                if (order.Status != OrderStatus.Ready)
                    return Results.Conflict(new { code = "not-ready", message = "Only a ready token can be called." });
                var now = DateTime.UtcNow;
                if (order.CalledAt.HasValue && (now - order.CalledAt.Value) < TimeSpan.FromSeconds(10))
                    return Results.Json(new { code = "call-too-soon", message = "Please wait a few seconds before calling this token again." },
                        statusCode: StatusCodes.Status429TooManyRequests);
                order.CalledAt = now;
                await db.SaveChangesAsync();
                await hub.Clients.Group($"tenant-{order.TenantId}").SendAsync("TokenCalled",
                    new { orderId = order.Id, tokenNumber = order.TokenNumber, calledAt = now });
                return Results.Ok(new { orderId = order.Id, tokenNumber = order.TokenNumber, calledAt = now });
            })
            .WithTags("Orders")
            .WithName("CallReadyToken")
            .WithSummary("Call a ready token out loud again on the token screen")
            .RequireAuthorization(p => p.RequireRole("kitchen", "cashier", "manager", "admin"))
            .RequireCapability(Capabilities.Tokens);

            return app;
        }

        private static async System.Threading.Tasks.Task<IResult> Change(
            Func<System.Threading.Tasks.Task<POSSystem.Models.KitchenOrder>> action,
            Func<POSSystem.Models.KitchenOrder, IResult> onSuccess)
        {
            try
            {
                return onSuccess(await action());
            }
            catch (KeyNotFoundException)
            {
                return Results.NotFound();
            }
            catch (OrderConflictException ex)
            {
                return Results.Conflict(new { message = ex.Message });
            }
            catch (POSSystem.Billing.BilledOrderException ex)
            {
                return Results.Conflict(new { message = ex.Message, code = "billed" });
            }
            catch (OrderStateException ex)
            {
                return Results.Conflict(new { message = ex.Message, code = "cooking-started" });
            }
            catch (ArgumentException ex)
            {
                return Results.BadRequest(new { message = ex.Message });
            }
        }
    }
}
