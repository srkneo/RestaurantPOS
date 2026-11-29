using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public record PlatformTenantDto(int Id, string Name, bool IsActive, DateTime CreatedAt, int OutletCount, int StaffCount, DateTime? LastOrderAt,
        string? Plan = null, DateOnly? PaidUntil = null, string State = "none", string? OwnerPhone = null, string? OutletType = null);

    // C9: OutletType and Capabilities are optional. No type = restaurant (self-signup, older callers); no list = the type's features.
    public record CreateTenantRequest(string? RestaurantName, string? OutletName, string? OwnerName, string? OwnerEmail, string? OwnerPassword,
        string? OutletType = null, List<string>? Capabilities = null);

    // The POS owner's screen: list restaurants, add one with its owner, disable or enable it.
    public static class PlatformEndpoints
    {
        public const int StarterTables = 10;
        public const string OutletTypeAction = "OutletType";

        public static WebApplication MapPlatformEndpoints(this WebApplication app)
        {
            var group = app.MapGroup("/api/platform").RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform");

            group.MapGet("/tenants", async (AppDbContext db) => Results.Ok(await ListAsync(db)))
                .WithName("GetPlatformTenants").WithSummary("All restaurants with outlet and staff counts");

            group.MapGet("/outlet-types", () => Results.Ok(new
            {
                types = OutletTypes.All.Select(t => new { key = t.Key, name = t.Name, description = t.Description, capabilities = t.Capabilities }).ToList(),
                capabilities = Capabilities.All.Select(c => new { key = c.Key, name = c.Name, description = c.Description, dependsOn = c.DependsOn }).ToList()
            })).WithName("GetPlatformOutletTypes").WithSummary("Outlet types with their features, and every feature, for Add business");

            group.MapPost("/tenants", async (CreateTenantRequest req, AppDbContext db, UserManager<AppUser> users) =>
            {
                var (tenant, errors) = await CreateTenantAsync(req, db, users);
                if (tenant == null) return Results.ValidationProblem(errors!);
                var dto = (await ListAsync(db)).First(t => t.Id == tenant.Id);
                return Results.Created($"/api/platform/tenants/{tenant.Id}", dto);
            }).WithName("CreatePlatformTenant").WithSummary("Add a restaurant with its outlet type, first outlet, 10 tables and an owner");

            group.MapPost("/tenants/{id:int}/disable", (int id, AppDbContext db, TenantStatus status) => SetActive(id, false, db, status))
                .WithName("DisablePlatformTenant").WithSummary("Stop a restaurant: its staff can no longer sign in");

            group.MapPost("/tenants/{id:int}/enable", (int id, AppDbContext db, TenantStatus status) => SetActive(id, true, db, status))
                .WithName("EnablePlatformTenant").WithSummary("Let a disabled restaurant sign in again");

            return app;
        }

        // C9: the stored outlet type and capability JSON. No type = restaurant. No list = the type's features.
        // A ticked list that differs from the type's features is saved as type "custom". Call only after ValidateAsync passed.
        public static (string OutletType, string Capabilities) Choose(CreateTenantRequest req)
        {
            var type = OutletTypes.Find(req.OutletType?.Trim()) ?? OutletTypes.Find(OutletTypes.Restaurant)!;
            var typeJson = TenantCapabilities.ForType(type.Key);
            if (req.Capabilities == null) return (type.Key, typeJson);
            var json = TenantCapabilities.ToJson(req.Capabilities);
            var same = TenantCapabilities.Parse(json).SequenceEqual(TenantCapabilities.Parse(typeJson));
            return (same ? type.Key : OutletTypes.Custom, json);
        }

        // A restaurant with its first outlet, 10 tables and its owner (admin). Used by /platform and by self-signup.
        public static async Task<(Tenant? Tenant, Dictionary<string, string[]>? Errors)> CreateTenantAsync(CreateTenantRequest req, AppDbContext db, UserManager<AppUser> users)
        {
            var errors = await ValidateAsync(req, users);
            if (errors.Count > 0) return (null, errors);

            var (outletType, capabilities) = Choose(req);
            var tenant = new Tenant { Name = req.RestaurantName!.Trim(), IsActive = true, Capabilities = capabilities, OutletType = outletType };
            db.Tenants.Add(tenant);
            await db.SaveChangesAsync();

            var outlet = new Outlet { TenantId = tenant.Id, Name = req.OutletName!.Trim() };
            if (req.OutletType != null)
            {
                // The chosen type's settings preset (C2). A switch whose feature is unticked stays off.
                var keys = TenantCapabilities.Parse(capabilities);
                var settings = OutletTypes.ApplyPreset(req.OutletType.Trim(), OutletSettings.Parse("{}"));
                if (!keys.Contains(Capabilities.KitchenScreen)) settings.KitchenScreenEnabled = false;
                if (!keys.Contains(Capabilities.SimpleCounter)) settings.SimpleCounter = false;
                outlet.Settings = settings.ToJson();
            }
            db.Outlets.Add(outlet);
            await db.SaveChangesAsync();

            // Tables and the owner belong to the new restaurant, so switch to it while adding them.
            var tenantBefore = db.CurrentTenantId;
            var outletBefore = db.CurrentOutletId;
            db.CurrentTenantId = tenant.Id;
            db.CurrentOutletId = outlet.Id;
            try
            {
                for (var i = 1; i <= StarterTables; i++)
                {
                    db.RestaurantTables.Add(new RestaurantTable { TableNumber = i.ToString(), QRCodeString = $"t{tenant.Id}-table-{i}-qr", SortOrder = i });
                }
                db.AuditLogs.Add(new AuditLog
                {
                    TenantId = tenant.Id,
                    OutletId = outlet.Id,
                    Action = OutletTypeAction,
                    EntityType = nameof(Tenant),
                    EntityId = tenant.Id.ToString(),
                    Details = JsonSerializer.Serialize(new { outletType, capabilities = TenantCapabilities.Parse(capabilities) })
                });
                await db.SaveChangesAsync();

                var email = req.OwnerEmail!.Trim();
                var owner = new AppUser
                {
                    UserName = email, Email = email, EmailConfirmed = true, DisplayName = req.OwnerName!.Trim(),
                    TenantId = tenant.Id, OutletId = outlet.Id
                };
                var created = await users.CreateAsync(owner, req.OwnerPassword!);
                if (!created.Succeeded)
                {
                    return (null, new Dictionary<string, string[]>
                    {
                        ["owneremail"] = created.Errors.Select(e => e.Description).ToArray()
                    });
                }
                await users.AddToRoleAsync(owner, "admin");
            }
            finally
            {
                db.CurrentTenantId = tenantBefore;
                db.CurrentOutletId = outletBefore;
            }
            return (tenant, null);
        }

        private static async Task<IResult> SetActive(int id, bool active, AppDbContext db, TenantStatus status)
        {
            var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return Results.NotFound();
            if (tenant.IsActive != active)
            {
                tenant.IsActive = active;
                await db.SaveChangesAsync();
            }
            status.Forget(id);
            return Results.Ok((await ListAsync(db)).First(t => t.Id == id));
        }

        // Separate simple queries, joined in memory: the list is short and this works the same on every database.
        private static async Task<List<PlatformTenantDto>> ListAsync(AppDbContext db)
        {
            var tenants = await db.Tenants.AsNoTracking().OrderBy(t => t.Id).ToListAsync();
            var outlets = await db.Outlets.AsNoTracking().GroupBy(o => o.TenantId)
                .Select(g => new { TenantId = g.Key, Count = g.Count() }).ToListAsync();
            var staff = await db.Users.AsNoTracking().Where(u => !u.IsPlatformAdmin).GroupBy(u => u.TenantId)
                .Select(g => new { TenantId = g.Key, Count = g.Count() }).ToListAsync();
            var lastOrders = await db.KitchenOrders.IgnoreQueryFilters().AsNoTracking().GroupBy(o => o.TenantId)
                .Select(g => new { TenantId = g.Key, Last = g.Max(o => o.CreatedAt) }).ToListAsync();

            return tenants.Select(t => new PlatformTenantDto(
                t.Id,
                t.Name,
                t.IsActive,
                t.CreatedAt,
                outlets.FirstOrDefault(o => o.TenantId == t.Id)?.Count ?? 0,
                staff.FirstOrDefault(s => s.TenantId == t.Id)?.Count ?? 0,
                lastOrders.FirstOrDefault(o => o.TenantId == t.Id)?.Last,
                t.Plan, t.PaidUntil, Subscription.StateOf(t), t.OwnerPhone, t.OutletType)).ToList();
        }

        // All checks before anything is saved, so a bad form never leaves a half-made restaurant.
        public static async Task<Dictionary<string, string[]>> ValidateAsync(CreateTenantRequest req, UserManager<AppUser> users)
        {
            var errors = new Dictionary<string, string[]>();
            void Name(string key, string? value, string label)
            {
                var v = value?.Trim() ?? string.Empty;
                if (v.Length == 0) errors[key] = new[] { $"Enter the {label}." };
                else if (v.Length > 200) errors[key] = new[] { $"The {label} can be at most 200 characters." };
            }
            Name("restaurantname", req.RestaurantName, "business name");
            Name("outletname", req.OutletName, "outlet name");
            Name("ownername", req.OwnerName, "owner's name");
            if (!errors.ContainsKey("ownername") && req.OwnerName!.Trim().Length > 100)
                errors["ownername"] = new[] { "The owner's name can be at most 100 characters." };

            // C9: outlet type and features.
            if (req.OutletType != null && !OutletTypes.IsKnown(req.OutletType.Trim()))
                errors["outlettype"] = new[] { "Choose a known outlet type." };
            if (req.Capabilities != null)
            {
                if (req.OutletType == null)
                {
                    errors["capabilities"] = new[] { "Choose the outlet type before the features." };
                }
                else
                {
                    var problem = Capabilities.Validate(req.Capabilities);
                    if (problem != null) errors["capabilities"] = new[] { problem };
                }
            }

            var email = req.OwnerEmail?.Trim() ?? string.Empty;
            if (email.Length == 0 || !new EmailAddressAttribute().IsValid(email))
                errors["owneremail"] = new[] { "Enter a valid email address." };
            else if (await users.FindByEmailAsync(email) != null)
                errors["owneremail"] = new[] { "This email is already used by another account." };

            if (string.IsNullOrEmpty(req.OwnerPassword))
            {
                errors["ownerpassword"] = new[] { "Enter a password." };
            }
            else
            {
                var probe = new AppUser { UserName = email, Email = email };
                var problems = new List<string>();
                foreach (var validator in users.PasswordValidators)
                {
                    var result = await validator.ValidateAsync(users, probe, req.OwnerPassword);
                    if (!result.Succeeded) problems.AddRange(result.Errors.Select(e => e.Description));
                }
                if (problems.Count > 0) errors["ownerpassword"] = problems.ToArray();
            }
            return errors;
        }
    }
}
