using Microsoft.EntityFrameworkCore;
using POSSystem.Models;

namespace POSSystem.Data
{
    // TESTS1: results of the manual tests, for the platform owner only. Lengths and the index are on the class.
    public partial class AppDbContext
    {
        public DbSet<ManualTestResult> ManualTestResults { get; set; }
    }
}
