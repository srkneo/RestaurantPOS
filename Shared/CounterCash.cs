using System;
using System.Threading.Tasks;

namespace POSSystem.Data
{
    // GCASH1 (owner, 24 Dec 2026): the cash drawer of the grocery counter, for the modules that take money out of a drawer (expenses).
    // Billing does not know the grocery shifts; Retail answers here.
    public interface ICounterCash
    {
        // Notes cash put in (or taken out) in the open shift of the signed-in person, or of another person (user id). openedBefore: only
        // a shift that was open at that time counts. False: no such shift, nothing is noted. The caller saves it with its own change.
        Task<bool> NoteAsync(bool cashIn, decimal amount, string reason, string? person = null, DateTime? openedBefore = null);
    }
}
