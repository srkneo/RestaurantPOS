# AllInOne POS documentation

All project information lives here as Markdown, in the repo. Notion is no longer used (moved 27 Nov 2026).

## Plan and design

- [Architecture blueprint and plan](architecture.md): modular monolith, capability plugins, outlet templates, phases 0 to 10
- [Build plan](build-plan.md): how each phase is built, phases 1 to 3 task by task
- [Module map](module-map.md): where each feature, endpoint, screen and test lives (`docs/module-map.json`, `NOTES.md`)
- [Status](status.md): what is done, queued and next (updated with every change)
- [Terms of service](legal/terms-of-service.md) and [Privacy policy](legal/privacy-policy.md): drafts, the text of the /terms and /privacy pages
- [Handover](handover.md): who runs the queue now, automation, task file format, releases, rollbacks and open STOP decisions
- [Runner lessons](runner-lessons.md): known failure patterns and test requirements
- [Supermarket (DMart style) features and needs](supermarket-dmart-style.md): checkout, weighing, pricing, stock, returns, counter control, many stores
- [Product structure](product-structure.md): core, feature modules, vertical modules, outlet types, accounts plan and recent decisions
- [Research: F1 Software features](research/f1-software-features.md): what a Gujarat billing and accounting package offers (requirements only)
- [Billing gap specs (13 Dec 2026)](research/billing-gap-specs.md): 30 small tasks for delivery, hold, complimentary, open item, pay later, move items, BOGO, menus, split, offers, charges, advance orders, guests, customer history, quick settle
- [Roadmap, decisions and workflow](roadmap-decisions.md): history of versions and decisions (moved from Notion)

## Running it

- [Daily startup checklist](daily-startup-checklist.md)
- [Rename checklist (repo, folder, Docker images, runner)](rename-checklist.md)
- [Server runbook](../deploy/RUNBOOK.md)
- [Direct printing and receipt formats](printing.md)
- [Windows app](windows-app.md) (for users: [16. Windows app](user-guide/16-windows-app.md))
- [Fixing a bug from a Telegram alert (fix-bug.bat)](fixing-bugs.md)
- [Load test](../loadtest/README.md)

## User guide

- [User guide overview](user-guide/README.md)
- [Process note](user-guide/process-note.md)
- [2. First-time setup for a new restaurant (owner)](user-guide/02-first-time-setup-for-a-new-restaurant-owner.md)
- [3. Taking orders and billing (cashier and waiter)](user-guide/03-taking-orders-and-billing-cashier-and-waiter.md)
- [4. Kitchen screen and token screen](user-guide/04-kitchen-screen-and-token-screen.md)
- [5. Orders page, day close and expenses](user-guide/05-orders-page-day-close-and-expenses.md)
- [6. Stock and recipes](user-guide/06-stock-and-recipes.md)
- [7. Reservations](user-guide/07-reservations.md)
- [8. Reports, feedback and accountant exports](user-guide/08-reports-feedback-and-accountant-exports.md)
- [9. Guests: table QR ordering and feedback QR](user-guide/09-guests-table-qr-ordering-and-feedback-qr.md)
- [10. Shop PC edition: licence, updates and backups](user-guide/10-shop-pc-edition-licence-updates-and-backups.md)
- [11. Platform owner guide (Mahesh)](user-guide/11-platform-owner-guide-mahesh.md)
- [12. Common questions and fixes](user-guide/12-common-questions-and-fixes.md)
- [13. Loyalty guests](user-guide/13-loyalty-guests.md)
