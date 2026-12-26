using System;
using System.ComponentModel.DataAnnotations;
using Microsoft.EntityFrameworkCore;

namespace POSSystem.Models
{
    // TESTS1 (owner, 26 Dec 2026): one result of a manual test. Nothing is written over: the newest line of a test counts, the older ones are its history.
    // Only the platform owner has these; they belong to no business.
    [Index(nameof(CaseId))]
    public class ManualTestResult
    {
        public long Id { get; set; }
        [MaxLength(20)] public string CaseId { get; set; } = "";
        // Pass, Fail, Blocked, or empty: not run (again).
        [MaxLength(10)] public string Result { get; set; } = "";
        [MaxLength(1000)] public string? Note { get; set; }
        [MaxLength(200)] public string? By { get; set; }
        [MaxLength(60)] public string? Device { get; set; }
        [MaxLength(30)] public string Version { get; set; } = "";
        public DateTime At { get; set; }
    }
}
