using Microsoft.EntityFrameworkCore;
using POSSystem.Models;

namespace POSSystem.Data
{
    // FEED1: what the users write about the software. Lengths and indexes are on the class.
    public partial class AppDbContext
    {
        public DbSet<SoftwareFeedback> SoftwareFeedbacks { get; set; }
    }
}
