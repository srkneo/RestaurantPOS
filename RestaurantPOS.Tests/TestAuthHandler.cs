using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace RestaurantPOS.Tests
{
    public class TestAuthHandler : AuthenticationHandler<AuthenticationSchemeOptions>
    {
        public TestAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
            : base(options, logger, encoder) { }

        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            var role = Request.Headers.TryGetValue("X-Test-Role", out var r) ? r.ToString() : "admin";
            var tenant = Request.Headers.TryGetValue("X-Test-Tenant", out var t) ? t.ToString() : "1";
            var outlet = Request.Headers.TryGetValue("X-Test-Outlet", out var o) ? o.ToString() : "1";
            var claims = new[]
            {
                new Claim(ClaimTypes.Name, "test@pos.local"),
                new Claim(ClaimTypes.Email, "test@pos.local"),
                new Claim(ClaimTypes.Role, role),
                new Claim("tenant_id", tenant),
                new Claim("outlet_id", outlet)
            };
            var identity = new ClaimsIdentity(claims, "Test");
            // Optional second role (a Support session is admin + support).
            if (Request.Headers.TryGetValue("X-Test-Extra-Role", out var extra) && !string.IsNullOrEmpty(extra.ToString()))
                identity.AddClaim(new Claim(ClaimTypes.Role, extra.ToString()));
            // Optional: act as a real staff account (needed by "my account" endpoints such as 2-step sign-in).
            if (Request.Headers.TryGetValue("X-Test-User", out var userId) && !string.IsNullOrEmpty(userId.ToString()))
                identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, userId.ToString()));
            // Optional: the staff member's display name (the display_name claim of a real sign-in), used for names on orders and bills.
            if (Request.Headers.TryGetValue("X-Test-Name", out var displayName) && !string.IsNullOrEmpty(displayName.ToString()))
                identity.AddClaim(new Claim("display_name", displayName.ToString()));
            var ticket = new AuthenticationTicket(new ClaimsPrincipal(identity), "Test");
            return Task.FromResult(AuthenticateResult.Success(ticket));
        }
    }
}
