using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace POSSystem.Platform
{
    // One ready answer the AI may choose: its id, and the question that it answers.
    public record HelpAiChoice(string? Id, string? Title);
    public record AskHelpAi(string? Text, HelpAiChoice[]? Choices);
    // state: "found" (id), "none" (no answer fits) or "off" (not available now: the box shows what its own search found).
    public record HelpAiAnswerDto(string State, string? Id = null);

    // A checked question: at most 200 letters without names or long numbers, and at most 26 choices.
    public sealed record HelpAiQuestion(string Text, IReadOnlyList<(string Id, string Title)> Choices, int Business);
    // Id null = none of the choices.
    public sealed record HelpAiReply(string? Id);

    // HELP2: who picks the answer. LocalHelpAi (the model on a shop PC), CloudHelpAi (Amazon Bedrock) or NoHelpAi.
    // The AI never writes a word that a person sees: it only gives back the id of an answer that we wrote.
    public interface IHelpAi
    {
        // Can it take a question now? On a shop PC this also starts the model, so that the first question does not wait for it.
        Task<bool> ReadyAsync(int business, CancellationToken ct);
        // null = not available, too slow or an error. The Help box then goes on with its own search and says nothing.
        Task<HelpAiReply?> AskAsync(HelpAiQuestion question, CancellationToken ct);
    }

    public sealed class NoHelpAi : IHelpAi
    {
        public Task<bool> ReadyAsync(int business, CancellationToken ct) => Task.FromResult(false);
        public Task<HelpAiReply?> AskAsync(HelpAiQuestion question, CancellationToken ct) => Task.FromResult<HelpAiReply?>(null);
    }

    public static class HelpAiRules
    {
        public const string None = "none";
        // The best answers of the search ("titles" in help-ai.json: 20), and up to 4 questions back ("the bill or the kitchen ticket?").
        public const int MaxAsks = 4;
        // HELP3: "look up this order" and "look up this bill", for a question with a number.
        public const int MaxLooks = 2;
        public static int MaxChoices => HelpAiSettings.Current.Titles + MaxAsks + MaxLooks;

        // null = nothing to ask: no text, or no choice that is well formed.
        public static HelpAiQuestion? Check(AskHelpAi? asked, int business)
        {
            var text = HelpQuestionLog.Clean(asked?.Text);
            if (HelpQuestionLog.SameAs(text).Length < 2 || business <= 0) return null;
            var choices = (asked!.Choices ?? Array.Empty<HelpAiChoice>()).Where(c => c is not null && HelpAnswerRules.IsId(c.Id) && c.Id != None)
                .Select(c => (Id: c.Id!, Title: HelpQuestionLog.Clean(c.Title))).Where(c => c.Title.Length > 0).DistinctBy(c => c.Id).Take(MaxChoices).ToList();
            return choices.Count == 0 ? null : new HelpAiQuestion(text, choices, business);
        }

        // Everything that is sent besides the fixed instructions. windows/tools/help-ai-test writes the same text (help-ai-sample.json holds both to it).
        public static string Prompt(HelpAiQuestion q)
        {
            var text = new StringBuilder("Answers:\n");
            foreach (var (id, title) in q.Choices) text.Append(id).Append(": ").Append(title).Append('\n');
            return text.Append(None).Append(": no answer fits, or the question is not about the software\n\nQuestion: ").Append(q.Text).ToString();
        }

        // llama.cpp can then give back nothing else than one of these ids.
        public static string Grammar(HelpAiQuestion q) => "root ::= " + string.Join(" | ", q.Choices.Select(c => c.Id).Append(None).Select(id => $"\"{id}\""));

        // Exactly one id of the list; anything else counts as none.
        public static string? Pick(string? said, HelpAiQuestion q)
        {
            var id = said?.Trim();
            return q.Choices.Any(c => c.Id == id) ? id : null;
        }
    }
}
