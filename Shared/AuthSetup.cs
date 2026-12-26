using System;
using System.Linq;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Data
{
    public record LoginRequest(string Email, string Password);
    public record LoginCodeRequest(string? Challenge, string? Code);

    public class AppUserClaimsFactory : UserClaimsPrincipalFactory<AppUser, IdentityRole>
    {
        public AppUserClaimsFactory(UserManager<AppUser> userManager, RoleManager<IdentityRole> roleManager, IOptions<IdentityOptions> options)
            : base(userManager, roleManager, options) { }

        protected override async Task<ClaimsIdentity> GenerateClaimsAsync(AppUser user)
        {
            var identity = await base.GenerateClaimsAsync(user);
            identity.AddClaim(new Claim("tenant_id", user.TenantId.ToString()));
            identity.AddClaim(new Claim("outlet_id", user.OutletId.ToString()));
            identity.AddClaim(new Claim("display_name", user.DisplayName ?? user.Email ?? string.Empty));
            identity.AddClaim(new Claim("is_device", user.IsDevice ? "true" : "false"));
            return identity;
        }
    }

    public static class AuthSetup
    {
        // Roles a restaurant owner can give to staff. The platform role is never one of them.
        // waiter = captain mode: takes orders at the table, never bills.
        public static readonly string[] Roles = { "admin", "manager", "cashier", "waiter", "kitchen" };
        public const string PlatformRole = "platform";
        public const int DeviceLoginDays = 30;

        public static IServiceCollection AddPosAuth(this IServiceCollection services)
        {
            services.AddIdentity<AppUser, IdentityRole>(o =>
                {
                    o.Password.RequiredLength = 8;
                    o.User.RequireUniqueEmail = true;
                    o.Lockout.MaxFailedAccessAttempts = 5;
                    o.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
                })
                .AddEntityFrameworkStores<AppDbContext>()
                .AddDefaultTokenProviders()
                .AddClaimsPrincipalFactory<AppUserClaimsFactory>();

            services.ConfigureApplicationCookie(o =>
            {
                o.Cookie.Name = "pos.auth";
                // Not readable by page scripts, not sent from other sites' forms, and Secure whenever the visit is https
                // (behind Caddy the forwarded https is trusted: ASPNETCORE_FORWARDEDHEADERS_ENABLED).
                o.Cookie.HttpOnly = true;
                o.Cookie.SameSite = Microsoft.AspNetCore.Http.SameSiteMode.Lax;
                o.Cookie.SecurePolicy = Microsoft.AspNetCore.Http.CookieSecurePolicy.SameAsRequest;
                o.ExpireTimeSpan = TimeSpan.FromHours(12);
                o.SlidingExpiration = true;
                o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = 401; return Task.CompletedTask; };
                o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = 403; return Task.CompletedTask; };
            });

            // Deactivated staff and changed passwords end other sessions within a minute.
            services.Configure<SecurityStampValidatorOptions>(o => o.ValidationInterval = TimeSpan.FromMinutes(1));

            services.AddMemoryCache();
            services.AddSingleton<TenantStatus>();
            services.AddHttpClient("telegram-otp");
            services.AddSingleton<IOtpSender, TelegramOtpSender>();
            services.AddSingleton<PlatformOtp>();
            services.AddSingleton<AppTwoFactor>();
            services.AddSingleton<SubscriptionGate>();

            services.AddAuthorizationBuilder()
                .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
            return services;
        }

        public static WebApplication UsePosAuth(this WebApplication app)
        {
            app.UseAuthentication();
            app.UseAuthorization();

            app.Use(async (ctx, next) =>
            {
                if (ctx.User.Identity?.IsAuthenticated == true)
                {
                    var db = ctx.RequestServices.GetRequiredService<AppDbContext>();
                    if (int.TryParse(ctx.User.FindFirst("tenant_id")?.Value, out var tenantId)) db.CurrentTenantId = tenantId;
                    if (int.TryParse(ctx.User.FindFirst("outlet_id")?.Value, out var outletId)) db.CurrentOutletId = outletId;
                    db.CurrentUserId = ctx.User.FindFirst(ClaimTypes.NameIdentifier)?.Value;

                    // A disabled restaurant's open sessions stop working (within a minute, or at once on this server).
                    if (!ctx.User.IsInRole(PlatformRole)
                        && await ctx.RequestServices.GetRequiredService<TenantStatus>().IsDisabledAsync(db, db.CurrentTenantId))
                    {
                        ctx.Response.StatusCode = 401;
                        return;
                    }

                    // Cloud subscription ended (7 days after the paid-up date): no new orders, bills or payments;
                    // everything stays viewable and exportable.
                    if (!ctx.User.IsInRole(PlatformRole) && !HttpMethods.IsGet(ctx.Request.Method)
                        && (ctx.Request.Path.StartsWithSegments("/api/orders") || ctx.Request.Path.StartsWithSegments("/api/bills"))
                        && await ctx.RequestServices.GetRequiredService<SubscriptionGate>().IsSuspendedAsync(db, db.CurrentTenantId))
                    {
                        ctx.Response.StatusCode = 402;
                        await ctx.Response.WriteAsJsonAsync(new { message = "The subscription has ended. Pay to continue taking orders; everything stays viewable.", code = "subscription-ended" });
                        return;
                    }

                    bool InAny(params string[] roles) => roles.Any(ctx.User.IsInRole);
                    if (ctx.Request.Path.StartsWithSegments("/api/orders"))
                    {
                        // A waiter may place orders, add rounds, change items before cooking and move tables; nothing else.
                        var path = (ctx.Request.Path.Value ?? string.Empty).TrimEnd('/');
                        var waiterMay = InAny("waiter") && (path.Equals("/api/orders", StringComparison.OrdinalIgnoreCase)
                            || path.EndsWith("/add-items", StringComparison.OrdinalIgnoreCase)
                            || path.EndsWith("/items", StringComparison.OrdinalIgnoreCase)
                            || path.EndsWith("/move", StringComparison.OrdinalIgnoreCase)
                            || path.EndsWith("/move-items", StringComparison.OrdinalIgnoreCase));
                        if (HttpMethods.IsPost(ctx.Request.Method) && !InAny("cashier", "manager", "admin") && !waiterMay) { ctx.Response.StatusCode = 403; return; }
                        // DONE1 (owner, 26 Dec 2026): a cashier hands food over; the endpoint refuses every other step.
                        var cashierMay = InAny("cashier") && path.EndsWith("/status", StringComparison.OrdinalIgnoreCase);
                        if (HttpMethods.IsPut(ctx.Request.Method) && !InAny("kitchen", "manager", "admin") && !cashierMay) { ctx.Response.StatusCode = 403; return; }
                    }
                }
                await next();
            });
            return app;
        }

        private static IResult InvalidLogin() =>
            Results.Json(new { code = "invalid", message = "Invalid email or password." }, statusCode: StatusCodes.Status401Unauthorized);

        private static Task<string?> SupportPhoneAsync(AppDbContext db, CancellationToken ct) =>
            db.SupportSettings.AsNoTracking().Where(x => x.Id == 1).Select(x => x.Phone).FirstOrDefaultAsync(ct);

        public static WebApplication MapPosAuth(this WebApplication app)
        {
            app.MapPost("/api/auth/login", async (LoginRequest req, SignInManager<AppUser> signInManager, UserManager<AppUser> userManager, AppDbContext db,
                PlatformOtp otp, AppTwoFactor appCodes, HttpContext http, CancellationToken ct) =>
            {
                if (string.IsNullOrWhiteSpace(req.Email) || string.IsNullOrEmpty(req.Password)) return InvalidLogin();

                var user = await userManager.FindByEmailAsync(req.Email.Trim());
                if (user is null) return InvalidLogin();

                // OB8: the security log ties this attempt (right or wrong password) to the account.
                http.Items[POSSystem.Logging.SecurityEvents.UserItem] = user.Id;
                var check = await signInManager.CheckPasswordSignInAsync(user, req.Password, lockoutOnFailure: true);
                if (check.IsLockedOut)
                {
                    var now = DateTimeOffset.UtcNow;
                    var until = await userManager.GetLockoutEndDateAsync(user) ?? now.AddMinutes(15);
                    if (until <= now) until = now.AddMinutes(15);
                    var afterIst = TimeZoneInfo.ConvertTime(until, BusinessClock.FindZone(null)).ToString("HH:mm");
                    var isOwner = user.IsPlatformAdmin || await userManager.IsInRoleAsync(user, "admin");
                    var phone = isOwner ? await SupportPhoneAsync(db, ct) : null;
                    var whoType = isOwner ? "support" : "owner";
                    var who = !isOwner ? "the owner" : string.IsNullOrWhiteSpace(phone) ? "support" : $"support ({phone})";
                    return Results.Json(new
                    {
                        code = "locked-out",
                        message = $"Too many wrong tries. Try again after {afterIst} or ask {who} to reset the password.",
                        until,
                        now,
                        who,
                        whoType,
                        phone
                    }, statusCode: StatusCodes.Status423Locked);
                }
                if (!check.Succeeded) return InvalidLogin();

                // Checked only after the password matches, so callers cannot probe disabled accounts or businesses.
                if (!user.IsActive)
                {
                    return Results.Json(new
                    {
                        code = "account-disabled",
                        message = "This account is switched off. Ask the owner."
                    }, statusCode: StatusCodes.Status403Forbidden);
                }
                if (!user.IsPlatformAdmin && await db.Tenants.AnyAsync(t => t.Id == user.TenantId && !t.IsActive, ct))
                {
                    var phone = await SupportPhoneAsync(db, ct);
                    var phonePart = string.IsNullOrWhiteSpace(phone) ? "" : $" ({phone})";
                    return Results.Json(new
                    {
                        code = "business-disabled",
                        message = $"This business is switched off. Call support{phonePart}.",
                        phone
                    }, statusCode: StatusCodes.Status403Forbidden);
                }

                // Owners and managers who turned on an authenticator app: a second step with the app's 6-digit code.
                if (user.TwoFactorEnabled && !user.IsDevice)
                    return Results.Ok(new { twoStep = true, challenge = appCodes.Start(user), method = "app" });

                // Platform owner: a second step, a one-time code sent to Telegram (when the server has its bot set up).
                if (user.IsPlatformAdmin && otp.Required)
                {
                    var challenge = await otp.StartAsync(user, http.Connection.RemoteIpAddress?.ToString());
                    if (challenge == null) return Results.Json(new { message = "Could not send the sign-in code. Try again in a minute." }, statusCode: 503);
                    return Results.Ok(new { twoStep = true, challenge });
                }

                // Kitchen screen devices keep a persistent 30-day session; people get a 12-hour browser session.
                var props = new AuthenticationProperties { IsPersistent = user.IsDevice };
                if (user.IsDevice) props.ExpiresUtc = DateTimeOffset.UtcNow.AddDays(DeviceLoginDays);
                await signInManager.SignInAsync(user, props);
                return Results.Ok();
            }).AllowAnonymous().RequireRateLimiting(RateLimits.Login).WithName("Login").WithSummary("Sign in");

            app.MapPost("/api/auth/login/code", async (LoginCodeRequest req, PlatformOtp otp, AppTwoFactor appCodes, SignInManager<AppUser> signInManager, UserManager<AppUser> userManager) =>
            {
                if (appCodes.Has(req.Challenge))
                {
                    var appUser = await appCodes.VerifyAsync(req.Challenge, req.Code, userManager);
                    if (appUser is null) return Results.Unauthorized();
                    await signInManager.SignInAsync(appUser, new AuthenticationProperties { IsPersistent = false });
                    return Results.Ok();
                }
                var userId = otp.Verify(req.Challenge, req.Code);
                if (userId == null) return Results.Unauthorized();
                var user = await userManager.FindByIdAsync(userId);
                if (user is null || !user.IsActive || !user.IsPlatformAdmin) return Results.Unauthorized();
                await signInManager.SignInAsync(user, new AuthenticationProperties { IsPersistent = false });
                return Results.Ok();
            }).AllowAnonymous().RequireRateLimiting(RateLimits.Login).WithName("LoginCode").WithSummary("Second sign-in step: the code sent to Telegram");

            app.MapPost("/api/auth/logout", async (SignInManager<AppUser> signInManager) =>
            {
                await signInManager.SignOutAsync();
                return Results.Ok();
            }).WithName("Logout").WithSummary("Sign out");

            app.MapGet("/api/auth/me", (ClaimsPrincipal user) => Results.Ok(new
            {
                email = user.FindFirst(ClaimTypes.Email)?.Value,
                displayName = user.FindFirst("display_name")?.Value,
                isDevice = user.FindFirst("is_device")?.Value == "true",
                roles = user.FindAll(ClaimTypes.Role).Select(c => c.Value).ToArray(),
                tenantId = user.FindFirst("tenant_id")?.Value,
                outletId = user.FindFirst("outlet_id")?.Value
            })).WithName("Me").WithSummary("Who is signed in");
            return app;
        }
    }

    public static class IdentitySeed
    {
        public static async Task EnsureAsync(IServiceProvider services, IConfiguration config)
        {
            var roleManager = services.GetRequiredService<RoleManager<IdentityRole>>();
            foreach (var role in AuthSetup.Roles)
            {
                if (!await roleManager.RoleExistsAsync(role)) await roleManager.CreateAsync(new IdentityRole(role));
            }

            if (!await roleManager.RoleExistsAsync(AuthSetup.PlatformRole)) await roleManager.CreateAsync(new IdentityRole(AuthSetup.PlatformRole));
            var userManager = services.GetRequiredService<UserManager<AppUser>>();

            // Platform owner (super admin), from server settings Platform__Email and Platform__Password.
            var platformEmail = config["Platform:Email"];
            var platformPassword = config["Platform:Password"];
            if (!string.IsNullOrWhiteSpace(platformEmail) && !string.IsNullOrWhiteSpace(platformPassword)
                && await userManager.FindByEmailAsync(platformEmail) == null)
            {
                var owner = new AppUser
                {
                    UserName = platformEmail, Email = platformEmail, EmailConfirmed = true, DisplayName = "Platform owner",
                    TenantId = 0, OutletId = 0, IsPlatformAdmin = true
                };
                var made = await userManager.CreateAsync(owner, platformPassword);
                if (made.Succeeded) await userManager.AddToRoleAsync(owner, AuthSetup.PlatformRole);
            }

            var email = config["Admin:Email"];
            var password = config["Admin:Password"];
            if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(password)) return;

            if (await userManager.FindByEmailAsync(email) != null) return;

            var admin = new AppUser { UserName = email, Email = email, EmailConfirmed = true, DisplayName = "Owner", TenantId = 1, OutletId = 1 };
            var created = await userManager.CreateAsync(admin, password);
            if (created.Succeeded) await userManager.AddToRoleAsync(admin, "admin");
        }
    }
}
