using Microsoft.EntityFrameworkCore;
using POSSystem.Models;

namespace POSSystem.Data
{
    // HELP1c: the Help box. Both tables are for the whole platform, so they have no filter per business: every query on
    // HelpQuestions names the business itself. Lengths, the jsonb column and the index are on the classes.
    public partial class AppDbContext
    {
        public DbSet<HelpAnswer> HelpAnswers { get; set; }
        public DbSet<HelpQuestion> HelpQuestions { get; set; }
    }
}
