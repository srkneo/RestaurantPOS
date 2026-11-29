using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;

namespace POSSystem.Platform
{
    // C8: the features the signed-in business may use, so the app can hide the menus and pages of the others.
    // The same rule as the C6 filter: own list (C3) AND plan (C4) AND, on a shop PC, the signed lease (C5).
    // The platform owner and a caller without a business get every capability (the filter does not limit them either).
    public static class MeCapabilityEndpoints
    {
        public static async Task<IReadOnlyList<string>> For(ClaimsPrincipal user, AppDbContext db, IConfiguration config, LicenceService licence, CancellationToken ct = default)
        {
            if (user == null) throw new ArgumentException("User is missing.");
            if (user.IsInRole("platform")) return Capabilities.Keys;
            if (!int.TryParse(user.FindFirst("tenant_id")?.Value, NumberStyles.None, CultureInfo.InvariantCulture, out var tenantId) || tenantId <= 0)
                return Capabilities.Keys;
            var tenant = await db.Tenants.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId, ct);
            if (tenant == null) return Capabilities.Keys;
            var keys = PlanCapabilities.Effective(tenant, config);
            var lease = await licence.LeaseCapabilities(ct);
            if (lease == null) return keys;
            return keys.Where(k => lease.Contains(k)).ToList();
        }

        public static void MapMeCapabilityEndpoints(this WebApplication app)
        {
            app.MapGet("/api/me/capabilities", async (ClaimsPrincipal user, AppDbContext db, IConfiguration config, LicenceService licence, CancellationToken ct) =>
                Results.Ok(new { capabilities = await For(user, db, config, licence, ct) }))
                .RequireAuthorization()
                .WithTags("Platform")
                .WithName("GetMyCapabilities")
                .WithSummary("Features the signed-in business may use (own list, plan and shop PC lease)");
        }
    }
}
