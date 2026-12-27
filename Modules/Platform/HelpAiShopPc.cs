using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Threading;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace POSSystem.Platform
{
    public record ChooseHelpAi(bool Wanted, bool MobileData);

    // HELP2, shop PC: the download, the model that runs on the PC, and Admin > Licence > Help with AI.
    public static class HelpAiShopPc
    {
        public static void AddHelpAiShopPc(this IServiceCollection services)
        {
            services.AddSingleton<IHelpAiPc, HelpAiPc>();
            // No time limit for a big file; HelpAiFiles watches that something still comes in.
            services.AddSingleton(sp => new HelpAiFiles(new HttpClient { Timeout = Timeout.InfiniteTimeSpan }, sp.GetRequiredService<IHelpAiPc>(),
                sp.GetRequiredService<IConfiguration>(), sp.GetRequiredService<LicenceService>()));
            services.AddSingleton<HelpAiPause>();
            services.AddSingleton<IStartupFilter>(sp => sp.GetRequiredService<HelpAiPause>());
            services.AddSingleton<IHelpAiProgram, HelpAiProgram>();
            services.AddSingleton<LocalHelpAi>();
            services.AddHostedService<HelpAiWorker>();
        }

        public static void MapHelpAiShopPc(this WebApplication app)
        {
            var pc = app.MapGroup("/api/help/ai/pc").RequireAuthorization(p => p.RequireRole("admin")).WithTags("Help");

            pc.MapGet("/", (HelpAiFiles files) => Results.Ok(files.Describe()))
                .WithName("GetHelpAiPc").WithSummary("Shop PC: is the AI helper offered, loading or ready");

            pc.MapPut("/", (ChooseHelpAi choice, HelpAiFiles files) =>
            {
                try { return Results.Ok(files.Choose(choice.Wanted, choice.MobileData)); }
                catch (ArgumentException e) { return Results.ValidationProblem(new Dictionary<string, string[]> { ["wanted"] = new[] { e.Message } }); }
            })
                .WithName("ChooseHelpAiPc").WithSummary("Shop PC: adds the AI helper (a download) or removes it");
        }
    }
}
