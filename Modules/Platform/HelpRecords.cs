using System;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using Microsoft.EntityFrameworkCore;

namespace POSSystem.Models
{
    // HELP1c: an answer that the platform owner added without a new version. The document is the whole answer (HelpDocument)
    // in one jsonb column. An added answer with the id of a tested one takes its place. A shop PC keeps a copy.
    public class HelpAnswer
    {
        [Key, MaxLength(50)] public string Id { get; set; } = "";
        [Column(TypeName = "jsonb")] public string Document { get; set; } = "{}";
        public bool On { get; set; }
        [MaxLength(200)] public string? ChangedBy { get; set; }
        public DateTime ChangedAt { get; set; }
    }

    // HELP1c: a question that found no answer, or whose answer did not help (AnswerId). No name of a person, no long number.
    [Index(nameof(TenantId), nameof(AskedAt))]
    public class HelpQuestion
    {
        public long Id { get; set; }
        public int TenantId { get; set; }
        [MaxLength(200)] public string Text { get; set; } = "";
        [MaxLength(2)] public string Language { get; set; } = "en";
        [MaxLength(80)] public string Page { get; set; } = "/";
        [MaxLength(30)] public string Version { get; set; } = "";
        [MaxLength(50)] public string? AnswerId { get; set; }
        public DateTime AskedAt { get; set; }
    }

    // HELP2: how the AI helper of the website is set up (one row). There is no key: the server's own role signs in at Amazon.
    public class HelpAiSetup
    {
        public int Id { get; set; }
        public bool On { get; set; }
        [MaxLength(100)] public string Model { get; set; } = "";
        // Dollars for a million tokens, as in Amazon's price list.
        [Precision(9, 4)] public decimal DollarsIn { get; set; }
        [Precision(9, 4)] public decimal DollarsOut { get; set; }
        public int QuestionsPerDay { get; set; } = 30;
        [Precision(9, 2)] public decimal DollarsPerMonth { get; set; } = 5;
        [MaxLength(200)] public string? ChangedBy { get; set; }
        public DateTime ChangedAt { get; set; }
    }

    // HELP2: how much one business (0 = a test of the platform owner) used the AI helper on one day. Only numbers, never a question.
    [PrimaryKey(nameof(Day), nameof(TenantId))]
    public class HelpAiUse
    {
        public DateOnly Day { get; set; }
        public int TenantId { get; set; }
        public int Questions { get; set; }
        public long TokensIn { get; set; }
        public long TokensOut { get; set; }
        [Precision(12, 6)] public decimal Dollars { get; set; }
    }

    // HELP4: one change that was made from the Help box, or one undo (UndoOf). Before and After are the whole state of the thing, so
    // it can go back; Lines is what the card showed. A line is never changed or removed (AppDbContext.Audit.cs).
    [Index(nameof(TenantId), nameof(OutletId), nameof(CreatedAt))]
    [Index(nameof(UndoOf), IsUnique = true)]
    public class HelpChange : TenantEntity
    {
        public long Id { get; set; }
        [MaxLength(20)] public string Kind { get; set; } = "";
        [MaxLength(20)] public string ThingKind { get; set; } = "";
        public int ThingId { get; set; }
        [MaxLength(200)] public string ThingName { get; set; } = "";
        [Column(TypeName = "jsonb")] public string Before { get; set; } = "{}";
        [Column(TypeName = "jsonb")] public string After { get; set; } = "{}";
        [Column(TypeName = "jsonb")] public string Lines { get; set; } = "[]";
        // The sentence that was typed, without mail addresses and long numbers.
        [MaxLength(200)] public string? Typed { get; set; }
        [MaxLength(200)] public string? Reason { get; set; }
        [MaxLength(450)] public string? UserId { get; set; }
        [MaxLength(200)] public string? UserName { get; set; }
        [MaxLength(200)] public string? ApprovedBy { get; set; }
        public DateOnly BusinessDate { get; set; }
        // False: it can not be undone from here, and the card said so.
        public bool WayBack { get; set; } = true;
        // Unique: a change is undone once.
        public long? UndoOf { get; set; }
    }
}
