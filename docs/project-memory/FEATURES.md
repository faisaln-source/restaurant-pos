# Feature and architecture map

Inventory based on current App.tsx, routes, scripts, and TEST-RESULTS.md inspected
2026-11-15. It is a navigation map, not a promise that every edge case is tested.

## Architecture

- App exit: `main.tsx` mounts `ExitConfirmModal` outside App's early-return gates.
  Android lifecycle bridge in `lib/capacitor.ts` handles Back and native exit via
  `lib/tauri.ts`; login/home Back prompts, inner pages navigate, open overlays close
  first. Failed exit can be retried. Simulated native checks passed 2026-11-16;
  physical device behavior pending confirmation.

- `apps/web`: React 19, TypeScript, Vite, Tailwind, Zustand, React Router,
  Socket.IO; Capacitor Android/iOS wrappers.
- `apps/api`: Express, Prisma 5, PostgreSQL, JWT, bcrypt, Zod, Socket.IO.
  Entry point `src/index.ts`; features in `src/modules`, endpoints in `src/routes`.
- `apps/desktop`: Tauri/Rust Windows app with API sidecar and database startup.
  Release build script in `scripts/build-release.cjs`.
- `packages/license`: license tooling. Desktop release uses public-key verification;
  local vendor key material is private and must never be copied into memory.
- Authoritative API schema: `apps/api/prisma/schema.prisma`; desktop bundle contains
  copied schema/migrations. Keep bundle generation and migration copies aligned.

## Product areas and source locations

| Area | Implementation / behavior |
| --- | --- |
| Authentication | LoginPage.tsx; API modules/auth; email/password, PIN, refresh rotation, first-run administrator provisioning |
| Permissions | lib/permissions.ts, RoleGuard, API middleware/auth and route authorization; ADMIN, MANAGER, CASHIER, WAITER, KITCHEN |
| Dashboard | DashboardPage.tsx; operational counts and order/report summaries |
| Orders | OrdersPage.tsx, API modules/order; dine-in/takeaway/delivery, item notes, seats, kitchen handoff, cancellation/voiding |
| Tables | TablesPage.tsx, SeatReservationModal, API modules/table; capacity/sections, occupancy, seat reservation, floor positions, arrangement |
| Menu | MenuPage.tsx, DailyPriceBoardModal, API modules/menu; categories/dishes, photos, stock, daily prices, CSV, history protection |
| Inventory and production | /inventory page (sidebar, ADMIN/MANAGER), API /api/inventory. Kitchen stock tab: ingredients with unit, low-stock alert, used-today, purchase/waste/counted-stock updates, and a stock_movements history. Food cooked tab: Cooked/Sold/Left table per dish in its unit (plates, pieces or nos; MenuItem.stockUnit). Record cooking: searchable dish tiles, unit buttons, amount made, ingredients prefilled from the dish's saved usual batch (MenuItem.usualBatch plus per-portion amounts, scaled when the amount differs, editable), ingredients added by typing their name, Save as usual batch; cooking history, cancelled-portion returns. |
| Timed menu | /today-menu, kiosk and POS order screen filter by the active meal (Breakfast, Lunch, Tea & Snacks, Dinner). Configure times and the dish × meal grid in Inventory > Meal menus. A dish with no meal ticked is served all day. |
| Leftover offers | LeftoverAlert banner in AppShell and Stock > Offers tab; API /api/inventory/leftovers and /api/inventory/dishes/:id/offer. Offer price beats daily/day prices until offerEndsAt (end of restaurant day). WhatsApp message is opened with wa.me/?text= for the owner to send to a group; no automatic sending. |
| Customers and insights | /customers page (ADMIN/MANAGER), API /api/customers. Customers are added by hand or upserted from an order's customerPhone. Insights over 7/30/90 days: repeat customers, top dishes, bills per meal (meal derived from the meal schedule at order time). WhatsApp group invite link stored on RestaurantSetting. |
| Kitchen | KDSPage.tsx, kitchen-station routes; station assignment, prepare/ready/service transitions, socket updates |
| Bills | ReceiptModal.tsx, lib/kitchenTicket.ts; configured branding, tax/charges, printing, seat bills, WhatsApp sharing |
| External payment records | PaymentConfirmationModal.tsx, modules/payment/settlement.service.ts, lib/billBalances.ts; manual confirmation, seat/partial/full settlement and balance/table release in later work |
| Reports | ReportsPage.tsx and services/report.service.ts, API modules/report; date ranges, orders/items and recorded settlements in latest saved test report |
| Staff | StaffPage.tsx, modules/staff, lib/staff-pin.ts; roles, active state, unique PIN checks, profile updates |
| Settings | SettingsPage.tsx, settings routes, lib/restaurant-settings.ts; branding/tax/auto-confirm, stations, section charges, theme/server preferences |
| Pairing | DevicePairing.tsx, pairing.routes.ts; administrator pairing invitation QR and connection controls |
| Licensing | RestaurantLicenseGate, LicenseActivationScreen, API restaurant-license.ts, desktop license.rs; startup/license gates |
| Kiosk | KioskPage.tsx, kiosk routes/services; public customer ordering with current prices, tax/charges and confirmation |
| Backups | apps/api/scripts/backup-before-migrate.cjs; prior backup location recorded in TEST-RESULTS.md |

Web page access from App.tsx: Dashboard/Menu/Staff/Reports ADMIN or MANAGER;
Orders/Tables ADMIN/MANAGER/CASHIER/WAITER; Kitchen ADMIN/MANAGER/KITCHEN;
Settings ADMIN. API permissions must be checked independently of UI guards.

## Changes that must not be forgotten

Menu categories scroll with the page below 1024px and stay pinned in the desktop
sidebar at wider widths. Header subtitles appear at 1024px and up and truncate to
fit their row.

MenuImage is shared by Orders, Menu/edit preview and public Kiosk. Resolves against
connected server; on native failed local /uploads/ image loads, retries via native
Capacitor HTTP and renders returned image data. External hosts are not fetched through
that recovery path. Missing images fall back; URL changes reset failure state.
Automatic kitchen printing rejects common virtual PDF/XPS/OneNote/Fax queues with
explicit configuration guidance. Socket errors confirm items/order saved and distinguish
unconfigured, unavailable and timed-out printer failures without exposing driver traces.

Mobile pairing: Already paired opens PIN login immediately without waiting for
server setup checks; saved server also starts at PIN login. Pairing/setup/manual
connection use bounded native Capacitor HTTP on Android, browser fetch otherwise.
QR request checks server health first, displays editable scanned address and Retry,
reuses its secret claim when retrying the same QR/server, and resumes approval checks
after temporary connection failures. Stop waiting cancels local polling. API request
retry accepts only the same claim for pending/approved unexpired invitation.

Main Kitchen is the default menu station: form preselects it, API create/import and
empty/null updates resolve to it; updates without a station preserve an existing
assignment. Migration 20261116000000_default_main_kitchen backfills unassigned
items, preserving assigned ones. Startup repairs legacy unassigned rows. Default
station cannot be renamed/deactivated/deleted; deleting another station moves its
items to Main Kitchen. Specific station selection remains available. Printer
routing still uses the single configured kitchen queue, independently of KDS station.

Orders menu grid derives column count from available panel width (210px minimum,
or one column for narrower panels). Card price/day-rate block and full-width Add/
quantity controls occupy separate rows. Image-top badges wrap rather than overlap.

Staff cards constrain nested flex widths: long names/device email identifiers
truncate inside each card, full text remains in title tooltip, and options button
has reserved non-shrinking space.

Reports payment chart/legend shows Cash, Card and UPI only. Wallet/Split are hidden
from this display at user request; chart count covers displayed methods. Historical
payment records, backend categories and revenue totals are retained.

ReceiptModal now has number entry and one Send to WhatsApp action. User explicitly
selected typed-number text bills instead of image recipient selection. Opens wa.me
with validated international number (10 digits default to India) and full readable
text bill; user presses Send in WhatsApp. No image/download/copy/empty-chat controls.
Native desktop opens the same populated URL through open_external_url. Text helper
uses readable lines, not fixed-width code block. Windows PNG sharing bridge remains
in source but is no longer called from ReceiptModal. Actual WhatsApp send unverified.

Printers, Support and About are accessed through the header three-dot More options
menu on desktop/mobile, rather than main navigation.

Latest printer routing supersedes earlier per-client/automatic settlement notes.
Server settings hold separate kitchen and receipt queues. Staff/kiosk new orders
and additional items trigger server kitchen tickets. Admin socket event only
notifies. Receipt print is explicit after settlement and uses receipt printer.

Printers page selects a Windows-server installed printer per client. Authenticated
printer API uses Windows driver queue and accepts plain receipt text. Saved printer
enables silent helper/receipt jobs and automatic settlement receipt submission.
Physical output unverified and direct Android printer transport pending.

Support/About available to every authenticated staff role in mobile and desktop
navigation. Support call/email use provider build configuration; About displays
developer name. Feedback intentionally deferred by user. Silent printer selection
is requested but not implemented; current print transport uses system dialog.

Repeat customer orders: Orders table selection includes occupied tables and a
customer bill selector. Selecting an active bill appends only the new cart items
via POST /api/orders/:id/items instead of creating a second group or reservation.
The API rejects unavailable dishes on repeat additions and serializes additions with
settlement and order status updates. Added items and recalculated totals commit
in the same transaction.

Staff use Orders on mobile and desktop. Signed-in kiosk aliases redirect to Orders;
public kiosk remains separate for customer self-service. Mobile Orders starts with
table/seats, uses category dropdown and a review action below the menu, with a
single scrolling order body and separate action footer.

Receipt total must represent the bill, not an individual partial payment.
ReceiptModal normalizes payment Decimal strings; displayed, printed and downloaded
totals use the full order amount plus recorded tip, including partial settlements.
Actual external collection must not be represented as a gateway capture. Old Razorpay
services, dependency and route definitions still exist; the user's removal request
does not mean every legacy file has been deleted. Check live mounts and consumers.

Refresh tokens have unique identifiers and atomic consumption; client startup
shares refresh work. Settings persist server-side. Historical menu entities are
protected. Receipts escape user text. Socket/print duplication and stale kitchen
records were corrected in the saved November 14 test record.
