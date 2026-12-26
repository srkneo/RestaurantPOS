// HELP1: the questions a page shows before anything is typed, the most useful first; '*' fills up to 6 and serves every other page.
// The panel leaves out what this person may not open or this shop does not have.
export const PAGE_QUESTIONS = Object.fromEntries(Object.entries({
  '*': 'help-box print-bill-not sign-in',
  '/setup': 'print-setup add-staff',
  '/pos': 'print-bill-not',
  '/admin/staff': 'add-staff roles staff-reset-password staff-left manager-pin staff-role-change',
  '/admin/subscription': 'pay-pos pay-pos-i-paid pay-pos-yearly pay-pos-stopped leave-stop',
  '/admin/activity': 'who-did-it support-session staff-left',
  '/account/security': 'change-password two-step two-step-lost-phone sign-in-locked signed-out-alone',
  '/printer': 'print-setup print-bill-not print-test print-no-window print-cut-off print-symbols print-auto-bill',
  '/about': 'suggest-feature terms-where',
  '/help': 'help-box',
  '/guide': 'help-box',
  '/retail/labels': 'print-setup print-cut-off',
}).map(([page, ids]) => [page, ids.split(' ')]));
