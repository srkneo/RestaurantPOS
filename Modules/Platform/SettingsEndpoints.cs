using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public static class SettingsEndpoints
    {
        // C9c: the platform sets the outlet type and the features that come with it; the owner keeps the operational settings.
        public const string PresetRefused = "The outlet type is set by your provider. Ask them to change it.";
        public const string KitchenScreenRefused = "The kitchen screen is set by your provider. Ask them to change it.";
        public const string SimpleCounterRefused = "Simple counter is set by your provider. Ask them to change it.";

        public static WebApplication MapSettingsEndpoints(this WebApplication app)
        {
            app.MapGet("/api/store/settings", async (AppDbContext db) =>
            {
                var outlet = await Load(db);
                return outlet == null ? Results.NotFound() : Results.Ok(StoreRules.ToSettings(outlet, await OutletTypeOf(db)));
            })
            .WithName("GetOutletSettingsForScreens")
            .WithSummary("Outlet settings the POS and kitchen screens need");

            var admin = app.MapGroup("/api/admin/settings")
                .RequireAuthorization(p => p.RequireRole("admin"))
                .WithTags("Settings");

            admin.MapGet("/", async (AppDbContext db) =>
            {
                var outlet = await Load(db);
                return outlet == null ? Results.NotFound() : Results.Ok(StoreRules.ToSettings(outlet, await OutletTypeOf(db)));
            })
            .WithName("GetOutletSettings")
            .WithSummary("Outlet settings");

            admin.MapGet("/outlet-type", async (AppDbContext db) =>
            {
                var tenant = await db.Tenants.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(t => t.Id == db.CurrentTenantId);
                if (tenant == null) return Results.NotFound();
                var type = OutletTypes.Find(tenant.OutletType);
                return Results.Ok(new { outletType = type?.Key ?? OutletTypes.Custom, name = type?.Name ?? "Custom" });
            })
            .WithName("GetOwnOutletType")
            .WithSummary("The outlet type the platform set for this business (custom when none or unknown)");

            admin.MapPut("/", async (OutletSettingsDto dto, AppDbContext db) =>
            {
                var outlet = await Load(db);
                if (outlet == null) return Results.NotFound();
                var refused = Controlled(outlet.GetSettings(), dto);
                if (refused != null) return Refuse(refused);
                var errors = StoreRules.Validate(dto);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                StoreRules.Apply(outlet, dto);
                await db.SaveChangesAsync();
                return Results.Ok(StoreRules.ToSettings(outlet, await OutletTypeOf(db)));
            })
            .WithName("UpdateOutletSettings")
            .WithSummary("Change outlet settings (the kitchen screen and simple counter are set by the platform)");

            // C9c: quick setups are gone for the owner; the platform chooses the outlet type (C9, C9b).
            admin.MapPost("/preset", (PresetRequest req) => Refuse(PresetRefused))
            .WithName("ApplyOutletPreset")
            .WithSummary("Refused: the outlet type is set by the platform");

            return app;
        }

        // C9c: a change to a platform-controlled switch is refused. Sending the stored value (or no simpleCounter) is fine.
        public static string? Controlled(OutletSettings current, OutletSettingsDto dto)
        {
            if (current == null) throw new ArgumentException("Settings are missing.");
            if (dto.KitchenScreenEnabled != current.KitchenScreenEnabled) return KitchenScreenRefused;
            if (dto.SimpleCounter is bool simple && simple != current.SimpleCounter) return SimpleCounterRefused;
            return null;
        }

        private static IResult Refuse(string message) =>
            Results.Json(new { message }, statusCode: StatusCodes.Status403Forbidden);

        private static Task<Outlet?> Load(AppDbContext db) =>
            db.Outlets.FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);

        private static Task<string?> OutletTypeOf(AppDbContext db) =>
            db.Tenants.IgnoreQueryFilters().AsNoTracking()
                .Where(t => t.Id == db.CurrentTenantId)
                .Select(t => t.OutletType)
                .FirstOrDefaultAsync();
    }
}
