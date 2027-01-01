using Microsoft.EntityFrameworkCore;
using POSSystem.Alerts;
using POSSystem.Data;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using POSSystem.Hubs;
using POSSystem.Interfaces;
using POSSystem.Menu;
using POSSystem.Models;
using POSSystem.Orders;
using POSSystem.Platform;
using POSSystem.Billing;
using POSSystem.Inventory;
using POSSystem.Reservations;
using POSSystem.Loyalty;
using POSSystem.Retail;
using POSSystem.Repositories;
using POSSystem.Services;
using POSSystem.Staff;
using NLog;
using NLog.Web;
using System.IO;
using System.Text.Json.Serialization;
using Scalar.AspNetCore;
using POSSystem.Logging;

// WIN2a: on a Windows shop PC the settings and logs are in the shop's data folder.
var options = ShopHost.Options(args);

// Setup NLog for Dependency injection
var logger = NLog.LogManager.Setup().LoadConfigurationFromFile("nlog.config").GetCurrentClassLogger();
logger.Info("Starting the AllInOne POS server...");

try
{
    var builder = WebApplication.CreateBuilder(options);
    builder.AddShopHost(args);

    builder.Logging.ClearProviders();
    builder.Host.UseNLog();
    // OB3: errors to Sentry only when SENTRY_DSN is set (production server).
    builder.AddPosSentry();
    // OB4: traces and metrics to Grafana Cloud only when OTEL_EXPORTER_OTLP_ENDPOINT is set.
    builder.AddPosTelemetry();

    builder.Services.AddDbContext<AppDbContext>(options =>
        options.UseNpgsql(builder.Configuration.GetConnectionString("DefaultConnection")));

    builder.Services.AddCors(options =>
    {
        options.AddPolicy("AllowFrontend", policy =>
            policy.WithOrigins("http://localhost:5173")
                   .AllowAnyMethod()
                   .AllowAnyHeader()
                   .AllowCredentials()); // needed for SignalR
    });

    builder.Services.AddOpenApi();
    builder.Services.AddSignalR().AddJsonProtocol(o => o.PayloadSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
    builder.Services.AddProblemDetails(o => o.CustomizeProblemDetails = RequestIds.AddToProblem);
    builder.Services.AddPosAuth();
    builder.Services.AddPosKeyStorage();
    builder.Services.AddMenuScan();
    builder.Services.AddPixabayPhotos();
    builder.Services.AddRetailBillPhoto();
    builder.Services.AddPosRateLimits(builder.Configuration);
    TestServers.KeepSmall(builder.Services, builder.Configuration, builder.Environment);
    builder.Services.AddPosLicence(builder.Configuration);
    builder.Services.AddTelegramErrorAlerts(builder.Configuration);
    builder.Services.AddSubscriptionReminders();
    builder.Services.AddHealthChecks().AddDbContextCheck<AppDbContext>("database", tags: new[] { "ready" });
    // QA5a: request and server error counts for GET /health/errors (the release watch reads them).
    builder.Services.AddSingleton<ErrorCounter>();
    builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));

    builder.Services.AddScoped<IOrderRepository, OrderRepository>();
    builder.Services.AddHostedService<SecurityEventCleanup>();
    builder.Services.AddScoped<IOrderService, OrderService>();
    builder.Services.AddScoped<BillService>();
    // QA4a: outgoing work for outside services (adapters are registered by later tasks, one per service).
    builder.Services.AddSingleton(new POSSystem.Integrations.AdapterPolicy());
    builder.Services.AddScoped<POSSystem.Integrations.IntegrationOutbox>();
    builder.Services.AddScoped<POSSystem.Integrations.IntegrationDispatcher>();
    builder.Services.AddScoped<DayCloseService>();
    builder.Services.AddScoped<TipService>();
    builder.Services.AddScoped<ICounterCash, POSSystem.Retail.RetailCashDrawer>();
    builder.Services.AddScoped<ExpenseService>();
    builder.Services.AddScoped<StockService>();
    builder.Services.AddScoped<ReservationService>();
    builder.Services.AddScoped<CustomerService>();
    builder.Services.AddScoped<OfferService>();
    builder.Services.AddScoped<DueService>();
    builder.Services.AddScoped<AdvanceService>();
    builder.Services.AddHostedService<AdvanceReleaseWorker>();
    builder.Services.AddSingleton<KitchenPairing>();
    builder.Services.AddMemoryCache();
    builder.Services.AddScoped<ApprovalService>();
    builder.Services.AddScoped<CreditNoteService>();
    builder.Services.AddScoped<LicenceIssuer>();
    builder.Services.AddScoped<SupportService>();
    builder.Services.AddScoped<IMenuItemRepository, MenuItemRepository>();
    builder.Services.AddScoped<IMenuItemService, MenuItemService>();

    var app = builder.Build();
    // /health: the app is running. /health/ready: it can also reach the database (used by the uptime check).
    app.MapHealthChecks("/health", new HealthCheckOptions { Predicate = _ => false }).AllowAnonymous();
    app.MapHealthChecks("/health/ready", new HealthCheckOptions { Predicate = c => c.Tags.Contains("ready") }).AllowAnonymous();
    app.MapQuickSignIn();
    app.MapPosAuth();
    app.MapAppTwoFactorEndpoints();
    app.MapPasswordChangeEndpoints();
    app.MapSupportAccessEndpoints();
    app.MapSupportDayLoginEndpoints();
    app.MapStaffEndpoints();
    app.MapKitchenPairing();
    app.MapMenuEndpoints();
    app.MapMenuCardEndpoints();
    app.MapMenuImportEndpoints();
    app.MapOrderEndpoints();
    app.MapTableEndpoints();
    app.MapLogoAndAuditEndpoints();
    app.MapStoreEndpoints();
    app.MapSettingsEndpoints();
    app.MapPlatformEndpoints();
    app.MapMeCapabilityEndpoints();
    app.MapSubscriptionEndpoints();
    app.MapBillEndpoints();
    app.MapBillShareEndpoints();
    app.MapComplimentaryEndpoints();
    app.MapDayCloseEndpoints();
    app.MapTipEndpoints();
    app.MapReportEndpoints();
    app.MapExpenseEndpoints();
    app.MapStockEndpoints();
    app.MapRecipeEndpoints();
    app.MapStockLinkEndpoints();
    app.MapReservationEndpoints();
    app.MapLoyaltyEndpoints();
    app.MapOfferEndpoints();
    app.MapDueEndpoints();
    app.MapAdvanceOrderEndpoints();
    app.MapRetailEndpoints();
    app.MapQrOrderingEndpoints();
    app.MapDemoDataEndpoints();
    app.MapUserGuideEndpoints();
    app.MapReviewLinkEndpoints();
    app.MapGuestFeedbackEndpoints();
    app.MapDiscountLimitEndpoints();
    app.MapShopPrinterEndpoints();
    app.MapApprovalRulesEndpoints();
    app.MapApprovalEndpoints();
    app.MapLicenceEndpoints();
    app.MapLicenceServerEndpoints();
    app.MapMenuSyncServerEndpoints();
    app.MapMenuSyncShopEndpoints();
    app.MapAboutEndpoints();
    app.MapAndroidAppEndpoints();
    app.MapWindowsAppEndpoints();
    app.MapShopSetupEndpoints();
    app.MapClientErrorEndpoints();
    app.MapSecurityEventEndpoints();
    app.MapDiagnosticsEndpoints();
    app.MapErrorCountEndpoints();

    // OB1: request ID first, so every later log line and error response carries it.
    app.UseRequestIds();
    // QA5a: count every request and every 500; it sits outside the exception handler, so handled crashes count too.
    app.UseErrorCounts();

    // Requests slower than 1 second go to the log with their path, so load tests show where time is spent.
    app.Use(async (context, next) =>
    {
        var started = System.Diagnostics.Stopwatch.GetTimestamp();
        await next();
        var ms = (int)System.Diagnostics.Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        if (ms > 1000)
            app.Logger.LogWarning("Slow request {Method} {Path} {Status} {Ms} ms", context.Request.Method, context.Request.Path, context.Response.StatusCode, ms);
    });

    // A query value of the wrong type (take=abc) is the caller's mistake: 400, not 500 (UI1b).
    app.UseExceptionHandler(new ExceptionHandlerOptions
    {
        StatusCodeSelector = ex => ex is Microsoft.AspNetCore.Http.BadHttpRequestException bad ? bad.StatusCode : StatusCodes.Status500InternalServerError
    });
    app.UseShopScreens();
    app.UsePosAuth();
    app.UseRequestUserInLogs();
    app.UseMenuSyncGuard();
    app.UseSupportGuard();
    // OB8: sign-ins, password, staff and platform changes go to the security event log.
    app.UseSecurityEvents();
    if (!TestServers.Without("RateLimits", app.Configuration, app.Environment)) app.UseRateLimiter();
    app.UseMiddleware<LicenceGate>();

    var logDirectory = Path.Combine(Directory.GetCurrentDirectory(), "logs");
    if (!Directory.Exists(logDirectory))
    {
        Directory.CreateDirectory(logDirectory);
    }

    using (var scope = app.Services.CreateScope())
    {
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        if (db.Database.IsRelational()) { db.Database.Migrate(); } else { db.Database.EnsureCreated(); }
        SeedData.EnsureMenu(db);
        await IdentitySeed.EnsureAsync(scope.ServiceProvider, app.Configuration);

        // Tables 1 to 10 for a new restaurant
        if (!db.RestaurantTables.Any())
        {
            for (var i = 1; i <= 10; i++)
            {
                db.RestaurantTables.Add(new RestaurantTable { TableNumber = i.ToString(), QRCodeString = $"table-{i}-qr", SortOrder = i });
            }
            db.SaveChanges();
        }
    }
    // WIN2b: the installer of a Windows shop PC only wants the database ready.
    if (ShopHost.OnlyPrepares(args)) return;

    if (app.Environment.IsDevelopment())
    {
        app.MapOpenApi().AllowAnonymous();
        app.MapScalarApiReference().AllowAnonymous();
    }

    app.UseCors("AllowFrontend");
    app.UseHttpsRedirection();

    app.MapHub<OrderHub>("/orderHub");

    app.Run();
}
catch (Exception exception)
{
    logger.Error(exception, "Stopped program because of exception");
    throw;
}
finally
{
    // Flush and stop internal timers/threads before exit (avoids a crash on Linux)
    NLog.LogManager.Shutdown();
}

public partial class Program { }
