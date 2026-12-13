using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Orders
{
    // Used: the table had at least one order, so it cannot be deleted (old orders and bills point to it).
    // TBL1: Section is the floor or section of the table (null = none). A request without it clears it.
    public record TableDto(int Id, string TableNumber, bool IsActive, int SortOrder, bool Used = false, string? Section = null);
    public record TableRequest(string? TableNumber, bool IsActive = true, int SortOrder = 0, string? Section = null);

    public static class TableEndpoints
    {
        public static WebApplication MapTableEndpoints(this WebApplication app)
        {
            // C7d: a business without tables gets the C6 403 with "Tables is not in your plan..." on every table admin endpoint.
            var group = app.MapGroup("/api/admin/tables").RequireAuthorization(p => p.RequireRole("admin", "manager")).WithTags("Tables").RequireCapability(Capabilities.Tables);

            group.MapGet("/", async (AppDbContext db) =>
                Results.Ok(await db.RestaurantTables.Where(t => t.OutletId == db.CurrentOutletId).OrderBy(t => t.SortOrder).ThenBy(t => t.Id)
                    .Select(t => new TableDto(t.Id, t.TableNumber, t.IsActive, t.SortOrder, db.KitchenOrders.Any(o => o.TableId == t.Id), t.Section)).ToListAsync()))
                .WithName("GetAdminTables").WithSummary("List all tables, including tables not in use");

            group.MapPost("/", async (TableRequest req, AppDbContext db) =>
            {
                var errors = await Validate(db, req, null);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                var table = new RestaurantTable { TableNumber = req.TableNumber!.Trim(), QRCodeString = $"table-{req.TableNumber!.Trim()}-qr", IsActive = req.IsActive, SortOrder = req.SortOrder, Section = CleanSection(req.Section) };
                db.RestaurantTables.Add(table);
                await db.SaveChangesAsync();
                return Results.Created($"/api/admin/tables/{table.Id}", ToDto(table));
            }).WithName("CreateTable").WithSummary("Add a table");

            group.MapPut("/{id:int}", async (int id, TableRequest req, AppDbContext db) =>
            {
                var table = await db.RestaurantTables.FirstOrDefaultAsync(t => t.Id == id);
                if (table == null) return Results.NotFound();
                var errors = await Validate(db, req, id);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                table.TableNumber = req.TableNumber!.Trim();
                table.IsActive = req.IsActive;
                table.SortOrder = req.SortOrder;
                table.Section = CleanSection(req.Section);
                await db.SaveChangesAsync();
                return Results.Ok(ToDto(table));
            }).WithName("UpdateTable").WithSummary("Rename a table or mark it not in use");

            group.MapDelete("/{id:int}", async (int id, AppDbContext db) =>
            {
                var table = await db.RestaurantTables.FirstOrDefaultAsync(t => t.Id == id);
                if (table == null) return Results.NotFound();
                // A table that ever had an order stays, so old orders and bills keep it; mark it not in use instead.
                if (await db.KitchenOrders.AnyAsync(o => o.TableId == id))
                    return Results.Conflict(new { message = "This table has orders, so it cannot be deleted. Mark it not in use instead." });
                db.RestaurantTables.Remove(table);
                await db.SaveChangesAsync();
                return Results.NoContent();
            }).WithName("DeleteTable").WithSummary("Delete a table that never had an order");

            return app;
        }

        private static TableDto ToDto(RestaurantTable t) => new(t.Id, t.TableNumber, t.IsActive, t.SortOrder, false, t.Section);

        // TBL1: spaces around the name are dropped; an empty name means no section.
        private static string? CleanSection(string? section) => string.IsNullOrWhiteSpace(section) ? null : section.Trim();

        private static async Task<Dictionary<string, string[]>> Validate(AppDbContext db, TableRequest req, int? id)
        {
            var errors = new Dictionary<string, string[]>();
            var number = req.TableNumber?.Trim();
            if (string.IsNullOrEmpty(number) || number.Length > 20)
                errors["tablenumber"] = new[] { "Enter a table number of up to 20 characters." };
            else if (await db.RestaurantTables.AnyAsync(t => t.OutletId == db.CurrentOutletId && t.TableNumber == number && t.Id != id))
                errors["tablenumber"] = new[] { "A table with this number already exists." };
            if (CleanSection(req.Section) is { Length: > 40 })
                errors["section"] = new[] { "Enter a floor or section name of up to 40 characters." };
            return errors;
        }
    }
}
