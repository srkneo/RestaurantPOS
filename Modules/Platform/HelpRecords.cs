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
}
