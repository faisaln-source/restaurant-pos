# System testing — 14 November 2026

## Final results

- 27 end-to-end browser test groups passed against the production web build in installed Google Chrome, using Playwright and a real PostgreSQL database.
- Browser runtime errors were zero. The runner exited successfully and removed its isolated database schema.
- API integration scenarios and all 21 authentication tests passed, including rapid refresh rotation and concurrent refresh requests.
- API TypeScript compilation and the web production build passed.
- 26 screenshots were captured, including Dashboard through Settings at 390px, 768px and 1440px widths, plus the mobile login and connection dialog. Mobile menu, settings, keypad and connection layouts were visually reviewed.
- Lint still reports warnings. Vite still reports its large-bundle and mixed static/dynamic import warnings.

The development app remains available at http://localhost:5173 with its API at http://localhost:4000. Final health checks returned API status `ok` and HTTP 200 for the web app.

## Browser coverage

- First installation and administrator creation, PIN and email login, repeated page reloads, password validation/change, logout and re-login.
- Administrator access to Dashboard, Orders, Tables, Menu, Kitchen, Staff, Reports and Settings. PIN login, navigation visibility and direct-route permissions for Waiter, Kitchen, Cashier and Manager.
- Profile persistence, sample menu loading/reset before order history, menu category creation/editing/deletion and dish creation, search, price editing, stock restrictions, daily price overrides, photo upload/retrieval, unused dish deletion and historical dish deletion protection.
- Table creation/editing/deletion, capacity and floor section configuration, status changes, grid/floor-plan viewing, drag position persistence after reload, auto-arrangement, order history and receipt viewing.
- Persistent restaurant branding, tax and automatic confirmation. Kitchen station creation/editing/assignment/deletion, section charge creation/toggling/deletion, preparation-time preference, theme switching and invalid server-address rejection.
- Dine-in ordering, seat assignment, tax/surcharge previews, kitchen preparation/ready actions and service handoff.
- Explicit payment confirmation, full settlement, partial seat settlement, mixed cash/card settlement, balance preservation and table release.
- Report data, recorded payments, date-range changes and empty ranges.
- Public kiosk pricing, checkout, tax/surcharge calculations and confirmation.
- Pairing invitation QR generation through the administrator dialog.
- Live cancellation updates across browser pages, kitchen removal, table release, corrected order status and cancellation revenue exclusion.
- Responsive page rendering and document overflow checks, keypad visibility and pairing button spacing.

## Issues corrected

- Refresh tokens could be identical within one second, causing rotation to delete the replacement token. Tokens now have unique identifiers, refresh consumption is atomic and client startup refresh requests share one pending operation.
- Save Profile previously reported success without updating the API. It now persists the name and updates the signed-in profile.
- Staff mutations left the visible list stale. Successful changes now trigger a refresh and API validation errors are displayed.
- Restaurant tax and auto-confirm preferences previously had no effect on orders. Administrator-controlled settings now persist in the database and drive server-side order creation. Existing orders retain their original tax when items are added.
- POS/kiosk previews omitted section charges, kiosk daily prices used base prices, and some tax labels were hardcoded. Previews, labels and server totals now agree.
- Kitchen tickets retained stale statuses and settled tickets. The display now refreshes existing records, removes closed/served orders and provides preparation/ready actions.
- Duplicate socket deliveries and print timing could repeat printing. Redundant broadcasts were removed and printing is guarded against repeats.
- Reports discarded payment data and omitted mixed/wallet payments. Payment records now load for the selected range. Voided orders no longer contribute revenue or sold-item counts.
- Printable receipts used demo business details and omitted extra charges. They now use configured details, show charges and escape user-supplied HTML text.
- A selected single seat had no selected-seat settlement action. Single and multiple selections now use the same settlement control.
- Historical menu reset failed with a database error. It now returns an actionable restriction and resets run transactionally. CSV import validation, atomicity and category creation counts were corrected.
- Server settings accepted invalid addresses. They now validate the address and check server readiness before switching.
- Theme controls could disagree between header and sidebar. Changes now synchronize.
- Toasts could block modal/drawer controls while hovering paused their expiry. Passive notifications now allow pointer input through them.
- Mobile menu search and settings fields were cramped. Their layouts now stack appropriately. Connection/pairing controls remain in a secondary dialog with consistent input/button gaps.

## Database changes and cleanup

The restaurant settings migration was applied to the development database after creating `.build-tools/db-backups/before-migrate-1794668205973.dump`. The bundled desktop schema and migration assets were synchronized. Browser tests used temporary schemas, and the two exploratory schemas were also removed. The cleanup check found zero remaining `browser_test_` schemas.

## Evidence and rerunning

- Browser result and screenshot directory — `.build-tools/browser_test_1794671303087/`.
- Production browser log — `.build-tools/e2e-production-browser.log`.
- Final API log — `.build-tools/e2e-final-api.log`.
- Reusable browser runner — `apps/api/scripts/test-browser.cjs`.

The runner requires a compiled API, a running web server and Playwright. The driver was installed locally with `npm.cmd install --prefix .build-tools/e2e --no-save --package-lock=false playwright`. It starts its own API against a temporary schema and cleans that schema up on completion.

Run `npm.cmd --prefix apps/api run test:browser` against the web dev server. To test a production preview, build the web app, start Vite preview and set `E2E_WEB_URL` to that preview address before running the same command.

## Remaining verification limits

Physical printer output, camera-based QR scanning, Android/iOS execution, native desktop startup/shutdown, WhatsApp delivery and live payment-provider callbacks were not exercised in this run. Browser printing checks inspected generated receipt content. Test settlements used isolated database records and performed no real financial transaction.

