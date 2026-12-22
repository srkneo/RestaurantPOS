using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    // P6-02a (Mahesh, 15 Dec 2026): VoidPinRequired, a cashier needs a manager PIN to take items off a bill.
    public record RetailSettingsDto(bool ShiftsRequired, bool VoidPinRequired);

    // Fields left out keep their value, so a later setting never resets an earlier one.
    public record RetailSettingsRequest(bool? ShiftsRequired, bool? VoidPinRequired);

    // P6-01a (Mahesh, 15 Dec 2026): the grocery counter's settings for this outlet. Everyone at the counter can read them;
    // only the owner or manager changes them.
    public static class RetailSettingsStore
    {
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };
        private static readonly string[] Keepers = { "admin", "manager" };

        // This outlet's settings; a new (unsaved) row with everything off when the owner never saved any.
        public static async Task<RetailSetting> GetAsync(AppDbContext db, bool tracked = false)
        {
            var outlet = db.CurrentOutletId;
            var query = db.RetailSettings.Where(s => s.OutletId == outlet);
            return await (tracked ? query : query.AsNoTracking()).FirstOrDefaultAsync() ?? new RetailSetting();
        }

        public static RetailSettingsDto ToDto(RetailSetting s) => new(s.ShiftsRequired, s.VoidPinRequired);

        public static IEndpointRouteBuilder MapRetailSettingsEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/settings").WithTags("Retail").RequireCapability(Capabilities.Retail);

            group.MapGet("", async (AppDbContext db) => Results.Ok(ToDto(await GetAsync(db))))
                .RequireAuthorization(p => p.RequireRole(Sellers)).WithName("GetRetailSettings").WithSummary("The grocery counter's settings for this outlet");

            group.MapPut("", async (RetailSettingsRequest req, AppDbContext db) =>
            {
                var settings = await GetAsync(db, tracked: true);
                if (settings.Id == 0) db.RetailSettings.Add(settings);
                if (req.ShiftsRequired is { } shifts) settings.ShiftsRequired = shifts;
                if (req.VoidPinRequired is { } pin) settings.VoidPinRequired = pin;
                await db.SaveChangesAsync();
                return Results.Ok(ToDto(settings));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("SaveRetailSettings").WithSummary("Change the grocery counter's settings");

            return app;
        }
    }
}
