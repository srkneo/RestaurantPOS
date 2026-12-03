using System;
using System.Globalization;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using POSSystem.Data;

namespace POSSystem.Platform
{
    // C6: an endpoint of a capability answers 403 when the caller's business does not have it:
    // its own list (C3) AND its plan (C4) AND, on a shop PC, the signed lease (C5). C7a-e put it on each module's endpoints.
    public sealed class CapabilityFilter : IEndpointFilter
    {
        public string Key { get; }

        public CapabilityFilter(string key)
        {
            if (!Capabilities.IsKnown(key)) throw new ArgumentException($"Unknown capability: {key}");
            Key = key;
        }

        public static string Message(string key) => $"{Capabilities.Find(key)!.Name} is not in your plan. Ask your provider to switch it on.";

        public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
        {
            var http = context.HttpContext;
            var user = http.User;
            // The platform owner and calls without a business (guests, sign-in) are not limited here; the endpoint's own rules apply.
            if (user.IsInRole("platform")) return await next(context);
            if (!int.TryParse(user.FindFirst("tenant_id")?.Value, NumberStyles.None, CultureInfo.InvariantCulture, out var tenantId) || tenantId <= 0)
                return await next(context);

            var db = http.RequestServices.GetRequiredService<AppDbContext>();
            var tenant = await db.Tenants.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId, http.RequestAborted);
            if (tenant == null) return await next(context);

            var config = http.RequestServices.GetRequiredService<IConfiguration>();
            var allowed = PlanCapabilities.Has(tenant, config, Key);
            if (allowed)
            {
                var lease = await http.RequestServices.GetRequiredService<LicenceService>().LeaseCapabilities(http.RequestAborted);
                if (lease != null && !lease.Contains(Key)) allowed = false;
            }
            if (allowed) return await next(context);
            return Results.Json(new { message = Message(Key), capability = Key }, statusCode: StatusCodes.Status403Forbidden);
        }
    }

    public sealed record CapabilityMetadata(string Key);

    public static class CapabilityFilterExtensions
    {
        // endpoint.RequireCapability(Capabilities.Reservations) on a route or a route group.
        public static TBuilder RequireCapability<TBuilder>(this TBuilder builder, string key) where TBuilder : IEndpointConventionBuilder
        {
            if (builder == null) throw new ArgumentException("Endpoint is missing.");
            var filter = new CapabilityFilter(key);
            // One convention for both (CapabilityFilterTests expects exactly one): metadata for the QA2 matrix and the C6 filter.
            builder.Add(e =>
            {
                e.Metadata.Add(new CapabilityMetadata(key));
                e.FilterFactories.Add((context, next) => invocation => filter.InvokeAsync(invocation, next));
            });
            return builder;
        }
    }
}
