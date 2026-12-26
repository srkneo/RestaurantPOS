// HELP1: the questions a page shows before anything is typed, the most useful first; '*' fills up to 6 and serves every other page.
// The panel leaves out what this person may not open or this shop does not have.
export const PAGE_QUESTIONS = Object.fromEntries(Object.entries({
  '*': 'first-steps key-list help-box screen-stuck change-language get-help print-bill-not sign-in',
  '/setup': 'setup-checklist store-details gstin-add print-setup add-staff practice',
  '/pos': 'print-bill-not',
  '/admin/staff': 'add-staff roles staff-reset-password staff-left manager-pin staff-role-change',
  '/admin/store': 'store-details gstin-add logo-add',
  '/admin/settings': 'settings-page text-too-small',
  '/admin/billing': 'billing-settings-page upi-id gst-mode bill-number-prefix paper-width bill-language',
  '/admin/subscription': 'pay-pos pay-pos-i-paid pay-pos-yearly pay-pos-stopped change-business-type leave-stop',
  '/admin/licence': 'licence-enter licence-ended licence-offline backup-how backup-warning shop-pc-update backup-restore',
  '/admin/activity': 'who-did-it support-session staff-left data-safe',
  '/account/security': 'change-password two-step two-step-lost-phone sign-in-locked signed-out-alone',
  '/printer': 'print-setup print-bill-not print-test print-no-window print-cut-off print-symbols print-auto-bill paper-width',
  '/about': 'get-help support-hours new-version-ready suggest-feature terms-where data-safe',
  '/help': 'find-guide help-box get-help key-list first-steps practice',
  '/guide': 'find-guide help-box get-help key-list first-steps practice',
  '/retail/shifts': 'word-z-x',
  '/retail/labels': 'print-setup print-cut-off',
  '/retail/display': 'upi-id',
}).map(([page, ids]) => [page, ids.split(' ')]));
