using System.Linq;
using Microsoft.EntityFrameworkCore;
using POSSystem.Models;

namespace POSSystem.Data
{
    // HELP1c: the Help box. The answers, questions and AI tables are for the whole platform, so they have no filter per
    // business: every query on HelpQuestions names the business itself. The changes (HELP4) have the filter
    // of every shop table (AppDbContext.Security.cs). Lengths, the jsonb column and the index are on the classes.
    public partial class AppDbContext
    {
        public DbSet<HelpAnswer> HelpAnswers { get; set; }
        public DbSet<HelpQuestion> HelpQuestions { get; set; }
        // HELP2: the AI helper of the website.
        public DbSet<HelpAiSetup> HelpAiSetups { get; set; }
        public DbSet<HelpAiUse> HelpAiUses { get; set; }
        // HELP4: every change made from the Help box, and every undo. Read it through HelpChangesHere: only the lines of this shop.
        public DbSet<HelpChange> HelpChanges { get; set; }
        public IQueryable<HelpChange> HelpChangesHere => HelpChanges.Where(c => c.TenantId == CurrentTenantId && c.OutletId == CurrentOutletId);
    }
}
