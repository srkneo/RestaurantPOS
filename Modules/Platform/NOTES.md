# Platform (`Modules/Platform`)

- **What it does**: Super-admin (`platform` role) control plane and tenant lifecycle: capabilities (`Capabilities.cs`, `CapabilityFilter.cs`, `PlanCapabilities.cs`), outlet types (`OutletTypes.cs`, `DemoMenus.cs`), signup/subscriptions/UPI claims (`Subscriptions.cs`, `SubscriptionPayments.cs`), shop PC licences/sync/backups (`LicenceService.cs`, `MenuSyncShop.cs`), settings (`SettingsEndpoints.cs`), audit log (`LogoAndAuditEndpoints.cs`) and support impersonation/day codes (`SupportAccess.cs`, `SupportDayLogin.cs`).
- **Main flow**: Platform endpoints require `AuthSetup.PlatformRole`; `CapabilityFilter` enforces per-request capabilities across modules; `LicenceService` verifies signed offline lease tokens when `Licence:Required=true`.
- **Help box** (HELP1c): `HelpEndpoints.cs`. Questions without an answer (`HelpQuestionLog.cs`, table `help."HelpQuestions"`: no names, no long numbers, 90 days, 500 per shop) and added answers (`HelpAnswerRules.cs`, `help."HelpAnswers"`, one jsonb document each). Shops read the answers at `/api/public/guide/help-answers` (ETag); a shop PC copies them every 6 hours (`HelpAnswerSync.cs`). The tested answers are in the client, `src/help`.
- **AI helper of the Help box** (HELP2): it only picks the id of one of our answers, or none (`HelpAiRules.cs`); it never writes a step. `IHelpAi`: `CloudHelpAi` (Amazon Bedrock in Mumbai with the server's role, limits per shop and month, tables `help."HelpAiSetups"` and `help."HelpAiUses"`), `LocalHelpAi` (llama.cpp on a Windows shop PC, files in `<data folder>\help-ai`, `HelpAiFiles.cs`), `NoHelpAi`. An error, a slow answer or a busy till is never shown: the box goes on with its own search. Everything about the model of the shop PC is in `help-ai.json`; `released` stays `false` until it was measured with `windows/tools/help-ai-test`.
- **Look up in the Help box** (HELP3): `GET /api/help/look/{kind}` only reads. Each module answers for its own things in a class `...Look.cs` that implements `IHelpLook` (`Shared/HelpLook.cs`); the app finds these classes by itself. The answer is a list of facts (`LookFact`: a key, never a sentence); the sentences are `helpLook.<key>` in the client. The client reads the question with its own rules (`src/help/look/lookParse.js`); more than one match is always asked, never guessed. The activity log is only read for the owner.
- **Changes from the Help box** (HELP4): `POST /api/help/change/card` shows what would change, `/do` makes it after Yes, `/{id}/undo/card` and `/{id}/undo` take it back, `GET /api/help/change` is the list. Each module makes the plan of its own changes in a class `...Changes.cs` that implements `IHelpChange` (`Shared/HelpChange.cs`); the app finds these classes by itself. A plan has the state before and after, the lines of the card and `Make`; the change and its line in `help.HelpChanges` are saved in one transaction with the row locked. `Stamp` is the state that the card was made from: when it is different on Yes, nothing is done and the card is shown new. A line of the log is never changed or removed (`AppDbContext.Audit.cs` refuses it); an undo is a new line with `UndoOf` (unique). Money typed wrong (`MoneyChanges.cs`, `RetailMoneyChanges.cs`) uses `Run` in place of `Make`: it calls the correction of the page itself (`PaymentFix.ChangeAsync`, `ExpenseService.Correct`, `RetailPaymentFix.ChangeAsync`, `RetailKhataBook.TakeBackAsync`, `RetailPurchaseCancel.CancelAsync`, `RetailCashDrawer.MoveAsync`) inside the same transaction, so its rules, PIN and log stay in one place. `WayBack = false` means that there is no undo; the card says so (`helpChange.noWay.*`). A new kind of change needs a safe way back or that line, a role in `ChangeKinds.RolesOf`, the texts `helpChange.*`, and a test that does it, undoes it and compares everything. Never: the lines or the total of a bill, the amount of a payment, refunds, tax, staff, passwords, many things at once. The AI helper has no part in a change.
- **Manual tests** (TESTS1): `ManualTestEndpoints.cs`, page `/platform/tests`. The tests are files (`docs/manual-tests/v<version>.json`, one for each version); the results are lines in `tests."ManualTestResults"`, never written over: the newest line of a test counts. A new version adds its file in its changelog task.
- **Rules**:
  - `RequireCapability` keeps metadata + filter inside ONE convention (`CapabilityFilterTests`).
  - Outlet types never drop capabilities without checking `Capabilities.WithDependencies`; owners get 403 changing platform-controlled settings (`SettingsEndpoints.cs`).
  - New UPI payment settings use `/api/platform/payment-settings` (never `/api/about` or support details).
- **Test skeleton**:
```csharp
public class MyPlatformTests : IClassFixture<WebApplicationFactory<Program>> {
    private sealed class FakeSender : IOtpSender { public bool Ready => false; public Task SendAsync(string m, CancellationToken ct) => Task.CompletedTask; }
    private readonly WebApplicationFactory<Program> _factory;
    public MyPlatformTests(WebApplicationFactory<Program> f) => _factory = f;
    private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1") {
        var c = f.CreateClient(); c.DefaultRequestHeaders.Add("X-Test-Role", role); c.DefaultRequestHeaders.Add("X-Test-Tenant", tenant); return c;
    }
    private static void SetTenant(WebApplicationFactory<Program> f, int id, string? caps) {
        using var scope = f.Services.CreateScope(); var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Tenants.IgnoreQueryFilters().Single(t => t.Id == id).Capabilities = caps; db.SaveChanges();
    }
}
```
- **Common mistakes**:
  - A fake `IOtpSender` returning `Ready => true` turns on platform 2FA and breaks password-only test sign-ins (`401`).
  - E2E server has NO platform account: E2E specs use `ownerApi()` (or mocked APIs in Vitest).
  - Never call external payment/OTP services inside billing transactions.
