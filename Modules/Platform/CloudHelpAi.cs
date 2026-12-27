using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Amazon;
using Amazon.BedrockRuntime;
using Amazon.BedrockRuntime.Model;
using Amazon.Runtime;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public sealed record BedrockSaid(string Text, long TokensIn, long TokensOut);

    // What the server asks Amazon Bedrock. Tests use their own.
    public interface IBedrock
    {
        Task<BedrockSaid> AskAsync(string model, string instructions, string prompt, CancellationToken ct);
    }

    // Region Mumbai, so a question does not leave India. The server signs in with a role; there is no key in the code, in the settings
    // or in the database. A Lightsail server has only Amazon's own role, which may take over ours (HelpAi:RoleArn, see deploy/RUNBOOK.md).
    public sealed class Bedrock : IBedrock, IDisposable
    {
        private readonly Lazy<AmazonBedrockRuntimeClient> _client;

        public Bedrock(IConfiguration config)
        {
            var settings = new AmazonBedrockRuntimeConfig { RegionEndpoint = RegionEndpoint.APSouth1, Timeout = CloudHelpAi.Limit, MaxErrorRetry = 0 };
            var role = config["HelpAi:RoleArn"]?.Trim();
            _client = new(() => string.IsNullOrEmpty(role) ? new AmazonBedrockRuntimeClient(settings)
                : new AmazonBedrockRuntimeClient(new AssumeRoleAWSCredentials(new InstanceProfileAWSCredentials(), role, "pos-help"), settings));
        }

        public async Task<BedrockSaid> AskAsync(string model, string instructions, string prompt, CancellationToken ct)
        {
            var said = await _client.Value.ConverseAsync(new ConverseRequest
            {
                ModelId = model,
                System = new List<SystemContentBlock> { new() { Text = instructions } },
                Messages = new List<Message> { new() { Role = ConversationRole.User, Content = new List<ContentBlock> { new() { Text = prompt } } } },
                InferenceConfig = new InferenceConfiguration { MaxTokens = 30, Temperature = 0 }
            }, ct);
            var text = string.Concat((said.Output?.Message?.Content ?? new List<ContentBlock>()).Select(c => c.Text));
            return new BedrockSaid(text, said.Usage?.InputTokens ?? 0, said.Usage?.OutputTokens ?? 0);
        }

        public void Dispose()
        {
            if (_client.IsValueCreated) _client.Value.Dispose();
        }
    }

    // HELP2, website: the AI of the cloud. Off until the platform owner switches it on; stops for a shop after its questions of the
    // day and for everybody at the cost of the month. Then the Help box goes on with the ready answers.
    public sealed class CloudHelpAi : IHelpAi
    {
        public static readonly TimeSpan Limit = TimeSpan.FromSeconds(4);
        // One server counts for all shops, so a lock here is enough to never go over a limit.
        private static readonly SemaphoreSlim One = new(1, 1);

        private readonly AppDbContext _db;
        private readonly IBedrock _bedrock;
        private readonly TimeProvider _time;
        private readonly ILogger<CloudHelpAi> _log;

        public CloudHelpAi(AppDbContext db, IBedrock bedrock, TimeProvider time, ILogger<CloudHelpAi> log)
        {
            _db = db;
            _bedrock = bedrock;
            _time = time;
            _log = log;
        }

        // The day and the month of the limits are those of India.
        private DateOnly Today => DateOnly.FromDateTime(_time.GetUtcNow().UtcDateTime.AddMinutes(330));

        public async Task<bool> ReadyAsync(int business, CancellationToken ct) => await _db.HelpAiSetups.AsNoTracking().FirstOrDefaultAsync(ct) is { On: true } setup && await MayAsk(setup, business, ct);

        private async Task<bool> MayAsk(HelpAiSetup setup, int business, CancellationToken ct)
        {
            var today = Today;
            var used = await _db.HelpAiUses.AsNoTracking().Where(u => u.Day == today && u.TenantId == business).Select(u => u.Questions).FirstOrDefaultAsync(ct);
            return used < setup.QuestionsPerDay && (await MonthAsync(_db, today, ct)).Dollars < setup.DollarsPerMonth;
        }

        public static async Task<HelpAiMonthDto> MonthAsync(AppDbContext db, DateOnly today, CancellationToken ct)
        {
            var from = new DateOnly(today.Year, today.Month, 1);
            var rows = await db.HelpAiUses.AsNoTracking().Where(u => u.Day >= from && u.Day <= today).ToListAsync(ct);
            return new HelpAiMonthDto(rows.Sum(r => r.Questions), rows.Where(r => r.TenantId > 0).Select(r => r.TenantId).Distinct().Count(), rows.Sum(r => r.Dollars));
        }

        public async Task<HelpAiReply?> AskAsync(HelpAiQuestion question, CancellationToken ct)
        {
            var setup = await _db.HelpAiSetups.AsNoTracking().FirstOrDefaultAsync(ct);
            if (setup is not { On: true } || !await Count(setup, question.Business, ct)) return null;
            return (await Send(setup, question, ct)).Reply;
        }

        // Used by "Test" too, also while the helper is off. Problem: for the platform owner, never for a shop.
        public async Task<(HelpAiReply? Reply, string? Problem)> Send(HelpAiSetup setup, HelpAiQuestion question, CancellationToken ct)
        {
            var instructions = HelpAiSettings.Current.Instructions;
            var prompt = HelpAiRules.Prompt(question);
            // Without an answer nobody tells what it cost, so a guess on the high side counts.
            long tokensIn = (instructions.Length + prompt.Length) / 2, tokensOut = 0;
            using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
            limit.CancelAfter(Limit);
            try
            {
                var said = await _bedrock.AskAsync(setup.Model, instructions, prompt, limit.Token);
                (tokensIn, tokensOut) = (said.TokensIn, said.TokensOut);
                return (new HelpAiReply(HelpAiRules.Pick(said.Text, question)), null);
            }
            // Whatever is wrong at Amazon (no role, no right, no such model, slow): the shop sees the ready answers.
            catch (Exception e) when (e is AmazonClientException or AmazonServiceException or OperationCanceledException or TimeoutException or InvalidOperationException or ArgumentException or System.IO.IOException or System.Net.Http.HttpRequestException)
            {
                var slow = e is OperationCanceledException or TimeoutException;
                // Never the question: only what went wrong.
                _log.LogWarning("The AI helper did not answer: {Reason}", slow ? "slower than 4 seconds" : e.Message);
                return (null, slow ? "It took longer than 4 seconds." : e.Message);
            }
            finally
            {
                await Add(question.Business, tokensIn, tokensOut, (tokensIn * setup.DollarsIn + tokensOut * setup.DollarsOut) / 1_000_000m);
            }
        }

        // Counts the question before it is sent; false = over a limit.
        private async Task<bool> Count(HelpAiSetup setup, int business, CancellationToken ct)
        {
            await One.WaitAsync(ct);
            try
            {
                if (!await MayAsk(setup, business, ct)) return false;
                (await Row(business)).Questions += 1;
                await _db.SaveChangesAsync(ct);
                return true;
            }
            finally { One.Release(); }
        }

        // Also when the person has closed Help meanwhile: it was paid for.
        private async Task Add(int business, long tokensIn, long tokensOut, decimal dollars)
        {
            await One.WaitAsync();
            try
            {
                _db.ChangeTracker.Clear();
                var row = await Row(business);
                row.TokensIn += tokensIn;
                row.TokensOut += tokensOut;
                row.Dollars += dollars;
                await _db.SaveChangesAsync();
            }
            finally { One.Release(); }
        }

        private async Task<HelpAiUse> Row(int business)
        {
            var today = Today;
            var row = await _db.HelpAiUses.FirstOrDefaultAsync(u => u.Day == today && u.TenantId == business);
            if (row is null) _db.HelpAiUses.Add(row = new HelpAiUse { Day = today, TenantId = business });
            return row;
        }
    }

    public record HelpAiMonthDto(int Questions, int Shops, decimal Dollars);
    // Dollars for a million tokens (Amazon's price list, Mumbai).
    public record HelpAiModelDto(string Id, string Name, decimal DollarsIn, decimal DollarsOut);
    public record SaveHelpAi(bool On, string? Model, decimal DollarsIn, decimal DollarsOut, int QuestionsPerDay, decimal DollarsPerMonth);
    public record HelpAiSetupDto(bool On, string Model, decimal DollarsIn, decimal DollarsOut, int QuestionsPerDay, decimal DollarsPerMonth, HelpAiMonthDto Month, HelpAiModelDto[] Models);

    public static class HelpAiSetupRules
    {
        // Prices of 21 December 2026; the owner can type others when Amazon changes them.
        public static readonly HelpAiModelDto[] Models =
        {
            new("google.gemma-3-4b-it", "Gemma 3 4B", 0.05m, 0.09m),
            new("google.gemma-3-12b-it", "Gemma 3 12B", 0.11m, 0.34m),
            new("google.gemma-3-27b-it", "Gemma 3 27B", 0.27m, 0.45m),
        };
        private static readonly Regex ModelPattern = new(@"^[a-z0-9][a-z0-9.:_-]{2,99}$", RegexOptions.CultureInvariant);

        public static HelpAiSetup Default() => new() { Model = Models[0].Id, DollarsIn = Models[0].DollarsIn, DollarsOut = Models[0].DollarsOut };

        public static Dictionary<string, string[]> Validate(SaveHelpAi s)
        {
            var errors = new Dictionary<string, string[]>();
            if (s.Model is null || !ModelPattern.IsMatch(s.Model)) errors["model"] = new[] { "Type the model id of Amazon Bedrock, for example google.gemma-3-4b-it." };
            if (s.DollarsIn is <= 0 or > 100) errors["dollarsIn"] = new[] { "Type the price from Amazon's list, between 0 and 100 dollars." };
            if (s.DollarsOut is <= 0 or > 100) errors["dollarsOut"] = new[] { "Type the price from Amazon's list, between 0 and 100 dollars." };
            if (s.QuestionsPerDay is < 1 or > 1000) errors["questionsPerDay"] = new[] { "Between 1 and 1000 questions." };
            if (s.DollarsPerMonth is < 1 or > 100) errors["dollarsPerMonth"] = new[] { "Between 1 and 100 dollars." };
            return errors;
        }
    }
}
