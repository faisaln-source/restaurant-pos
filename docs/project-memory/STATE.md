# Current state

Last updated: 2026-11-27, Asia/Calcutta.

## Latest completed work

- November 27 Razorpay removed at the user's request (old, unused): package,
  razorpay.service.ts, /api/payments/razorpay/* routes, web helpers, env keys. The
  plain UPI QR link (upi-qr.service.ts) stays. API and web tsc, API jest 21/21.
  Browser suite not rerun after this. Work for the single-PC client now lives in
  the private repo d:/works/restaurant-pos (faisaln-source/restaurant-pos-client).

- November 26 end of session (user paused, resuming tomorrow). Local API runs the
  latest build on port 4000 (started from a shell; restart with npm start in
  apps/api if it stopped). Open questions for the user: is the 6-hour leftover
  freshness right, or should it be per dish? Not yet done: desktop api-bundle schema
  refresh and native installer rebuilds with today's changes. Next: continue the
  user's screen-by-screen review (Kitchen stock just finished).

- November 26 Kitchen stock rework 3 and dark-mode fix. Buy soon / Used most today
  panels removed. Red low-stock banner with Show them. Filters: All, Low stock, Out
  of stock, Most used (top 10 this week), Not used this week, Used today; rows show
  week usage or last-used date. Tapping a row opens an ingredient dialog: stock /
  today / week figures, Bought/Wasted/Counted update, editable warning level, Used
  in (last 30 days, by dish with plates and times) and full history with the dish
  for cooking entries. API: inventory GET adds usedWeek and lastUsedAt; new GET
  /api/inventory/ingredients/:id/history. index.css now binds Tailwind dark: to the
  app's .dark class (it followed the OS setting, washing out light-theme colours);
  dashboard status badges are stronger. API/web tsc, build and all 32 browser groups
  passed (../../.build-tools/browser_test_1795713102636). Then rebuilt and restarted
  the local API (/health 200; history route 401 without auth).

- November 26 duplicates removed. Today's orders sheet deleted from Orders; its
  button now opens /bills. Bills gained Mark served (READY), Cancel bill
  (ADMIN/MANAGER, voids), payment buttons only for ADMIN/MANAGER/CASHIER, and a
  Closed today tab (paid with receipts, cancelled marked); WAITER can now open
  Bills. Customers: Who buys what tab removed; list sorts by visits with a Regular
  tag at 3+ visits. Reports gained Bills by meal for the chosen dates via
  /api/customers/insights?from&to (new from/to support). API/web tsc, build and all
  32 browser groups passed (../../.build-tools/browser_test_1795712121797). Then rebuilt and
  restarted the local API (/health 200). Order status labels on Dashboard, Tables
  and Orders now match Bills (Waiting, Accepted, Cooking, Ready to serve, Served,
  Paid, Cancelled) with darker readable colours; 32 browser groups passed
  (../../.build-tools/browser_test_1795712351844).

- November 26 later parcels on the same dine-in bill. Adding to an existing bill
  already supported per-line parcel; added shortcuts so staff do not create a new
  parcel bill by mistake: Bills cards (Add items / Add parcel items) and Today's
  orders (Add parcel items) open /orders?bill=<id>[&parcel=1], which preselects the
  table and bill; a "Pack the new dishes as parcel" switch sets new lines to parcel.
  New browser test confirms the parcel line joins the same order. Web build and all
  32 browser groups passed (../../.build-tools/browser_test_1795711625327). One
  earlier run had a one-off timeout in the staff role-navigation step that did not
  repeat.

- November 26 kitchen tickets and screen fit. KDS tickets: min 340px columns,
  number and time on one line, readable type/table/customer pills, dish rows with
  name, PARCEL/Cooking tags and note under it, fixed-width action (Start cooking,
  green Food ready). Dashboard fills one screen at 1024px+ (bills list flexes and
  scrolls inside, compact Go to row); the browser layout check now asserts no
  page scroll on the dashboard at 1024/1440. Web build and all 31 browser groups
  passed (../../.build-tools/browser_test_1795710828626). Other long pages (Stock,
  Reports, Settings) still scroll by design.

- November 26 table picker and all-parcel bills. Table picker: segmented Free/Busy
  tabs; busy tables are clear cards with free-seat count, open bills (number,
  customer, amount) and the next action. A Dine in bill whose dishes are all marked
  Parcel, with no table or existing bill, is sent as a TAKEAWAY order without
  asking for a table. Web build and all 31 browser groups passed
  (../../.build-tools/browser_test_1795710408045).

- November 26 bug fix: switching the order type (Dine in -> Parcel -> Dine in)
  cleared the chosen table and existing bill, so items meant for the same
  customer became a new order. The table and bill are now kept across switches
  and an existing bill is only used for Dine in. Table picker wording: Choose a
  table / Free tables / Busy tables. New browser step reproduces the bug. Web build
  and all 30 browser groups passed (../../.build-tools/browser_test_1795709841760).

- November 26 kitchen-first parcels and parcel lines. Parcel and Delivery orders
  now only have Send to kitchen (no Make bill); billing happens from Bills or
  Today's orders. Dine-in bills can mark single lines as parcel: OrderItem.isParcel
  (migration 20261126220000_parcel_lines), accepted on create and add-items,
  toggled per cart line (Eat here / Parcel), shown as PARCEL on the kitchen screen
  and printed ticket and as (parcel) on receipts. API/web tsc, build and all 30
  browser groups passed (../../.build-tools/browser_test_1795709097445). Then backed up
  (../../.build-tools/db-backups/pre-parcel-lines-20261126-214156.dump, 36 tables),
  applied the migration and restarted the local API (/health 200). Removed the
  per-dish seat buttons (All/1/2) from the cart: seats chosen above are shared
  across dishes automatically. All 30 browser groups passed
  (../../.build-tools/browser_test_1795709577942).

- November 26 dish groups renamed in the local database so they are not confused
  with meal times: Breakfast -> Tiffin, Tea & Snacks -> Snacks; order Tiffin, Rice &
  Meals, Curries & Fry, Breads, Snacks, Drinks, Desserts. seed-kerala-demo.cjs
  updated to match. Orders shows only groups with dishes sellable now. Web build
  and all 30 browser groups passed (../../.build-tools/browser_test_1795708587669).

- November 26 Orders sections and Today's orders. stock.service menuSection():
  READY (cooked for this meal), MADE_TO_ORDER (made fresh, this meal), LEFTOVER
  (cooked for another meal, portions>0, latest batch within FRESH_HOURS=6).
  Used by /api/menu/items?current=true (adds section and cookedAt), the kiosk
  menu and takePortions (refuses stale food). Orders shows three headed groups;
  Today's orders has a prominent button and Open/Paid/All tabs, search, plain
  status pills and large actions. 6-hour freshness is one constant, pending user
  confirmation. All 30 browser groups passed
  (../../.build-tools/browser_test_1795708306911). Rebuilt and restarted the local
  API: /health 200; the Dinner customer menu showed made-fresh drinks, dinner
  dishes and the Lunch-only Kerala Veg Meals as a fresh leftover.

- Created the editable client quotation at ../../output/quotations/MakeWise Restaurant POS Quotation.docx. Reopened the Word package and verified feature text and the pricing table. Visual rendering was unavailable. Client, rates and terms remain editable. Next: complete those fields before sending.

- November 26 customer details at payment: PaymentConfirmationModal has Name,
  Phone and Area fields (prefilled from the order; settle is blocked on an
  invalid phone). Before settling it calls new PATCH /api/orders/:id/customer
  (ADMIN/MANAGER/CASHIER), which updates the order and upserts the customer via
  saveCustomer() in order.service (also used by createOrder). Receipt WhatsApp
  number is prefilled from the order phone. API/web tsc, web build and all 30
  browser groups passed (../../.build-tools/browser_test_1795697957642). Rebuilt
  and restarted the local API on 4000 (also brings the made-fresh label);
  /health 200, PATCH /api/orders/x/customer 401 without auth.

- November 26 Stock tabs simplified (user screenshots). Kitchen stock: compact rows
  (name, status dot, level bar, amount, Update) with a side panel Buy soon (with
  Bought shortcut) and Used most today bar chart; Update opens a dialog with
  Bought/Wasted/Counted and that ingredient's recent changes (separate history
  card removed). Food cooked: totals (cooked/sold/left), Ready to sell rows with
  a sold-vs-left stacked bar, numbered Record cooking form with 10/25/50 quick
  plates and a not-enough-stock warning, history shows 5 with Show all.
  Meal menus: 24h timeline with meal colours and a now marker, meal picker with
  dish counts, tap-to-toggle dish chips with search, Undo changes. Inventory GET
  now includes madeToOrder (needs API restart to show the made-fresh label).
  Web/API tsc, web build and all 30 browser groups passed
  (../../.build-tools/browser_test_1795697617494). Not inspected with real data.

- November 26 meal bar, compact leftover alert, Bills page. GET /api/menu/meal-now
  (any signed-in role) returns meal/nextMeal/minutesLeft via mealStatus() in
  stock.service (also used by /api/inventory/leftovers). Leftover alert is one
  line (next meal, plates and dish count) with See food left (FoodLeftDialog,
  lowest first, searchable) and Give offer price. Orders shows a meal bar (now
  serving, next meal time, plates left, running low count, See food left); the
  separate Running low strip was removed. New /bills page (ADMIN/MANAGER/CASHIER,
  sidebar + dashboard tile): open bills with search and type filter, Take payment
  via PaymentConfirmationModal, Paid today with receipts. Settling from Tables is
  unchanged. API tsc, web build and all 30 browser groups passed
  (../../.build-tools/browser_test_1795696873849). Then, on user request: rebuilt and
  restarted the local API on 4000; /health 200, /api/menu/meal-now 401 without
  auth (route present).

- November 26 cook-before-sell: MenuItem.madeToOrder (migration
  20261126200000_made_to_order). Batch-cooked dishes (default) only reach the
  Orders/kiosk menu after a batch is recorded and orders for uncooked dishes are
  refused; made-fresh dishes are always sellable. Orders cards show N left /
  Only N left (<=5) / Sold out, a Running low strip, a no-food-ready message,
  and the cart cannot exceed plates left. Menu dish form has a Cooked in batches /
  Made fresh choice; cards show ready count. Sample menu loader marks dishes made
  fresh. API tsc, web build and all 29 browser groups passed
  (../../.build-tools/browser_test_1795696051398). Then, on user request: backed up
  (../../.build-tools/db-backups/pre-made-to-order-20261126-180011.dump, 36 tables),
  rebuilt, applied the migration, marked 4 Kerala drinks made fresh and restarted
  the API on 4000. /health 200; current menu at Tea & Snacks listed the 4 drinks
  and Egg Puffs (30 plates the user had cooked).

- November 26 old menu removed (user chose to delete old bills too): backup
  ../../.build-tools/db-backups/pre-old-menu-delete-20261126-174249.dump (36 tables
  listed). In one transaction deleted 89 payments, 238 order items, 96 orders,
  2 production batches, the 22 non-Kerala dishes and 4 empty groups; 11 tables
  set AVAILABLE. Left: 33 Kerala dishes, 7 groups, 0 orders. Reports now start
  from zero. Floor-map tiles shrunk to 156x104 so they fit the saved 176/124px
  spacing (they overlapped at 200px); Edit/Delete moved into the tile menu.
  All 29 browser groups passed (../../.build-tools/browser_test_1795695341309).

- November 26 Kerala demo photos and Stock rework. scripts/fetch-kerala-photos.cjs
  downloads freely licensed Wikimedia Commons photos (CC BY / BY-SA / CC0 only,
  title must contain the dish word) into apps/api/uploads/kerala-*.jpg and links
  dishes without a photo; credits in uploads/kerala-demo-credits.json. 32 of 33
  dishes have photos (Egg Puffs has none: no suitable match). Wrong picks were
  replaced after visual review (chapati, kattan chaya, pazham pori, egg puffs).
  Stock tab: ingredient cards with level bar, search, sort, filter chips
  (all/running low/out/used today), add form behind a button, Bought/Wasted/Counted
  buttons, history with ingredient filter and Show more. Food cooked: prepared
  food as cards with search. Offers: three WhatsApp message styles (meal
  specials, flash deal, polite) with a WhatsApp-style preview; no portions-left
  text; Send on WhatsApp disabled until 60 min before the next meal (UI only,
  wa.me share). Fresh results: web tsc and build passed, all 29 browser groups
  passed (../../.build-tools/browser_test_1795694926045). Not inspected: the new
  Stock cards with real data (test screenshot shows the empty state).

- November 26 Kerala demo data (user request, for testing stock logic): added
  apps/api/scripts/seed-kerala-demo.cjs (idempotent by name) and ran it on the
  local database after backup ../../.build-tools/db-backups/pre-kerala-demo-20261126-172606.dump
  (36 tables listed). Added 33 dishes with prices, meal periods and per-plate
  recipes, 5 dish groups (Drinks/Desserts reused), 25 ingredients with opening
  stock and low-stock levels (existing Sugar kept), meal times 7:00/12:00/15:30/19:00
  Asia/Kolkata. Second run added nothing. Live /api/kiosk/current-menu returned
  Tea & Snacks at 17:26 with the expected Kerala snacks. The 22 older sample
  dishes have no meal times, so they show all day. No batches recorded.

- November 26 second plain-language pass: Dashboard (date title, neutral stat
  cards, Take order button, plain bill table, Go to tiles incl. Stock and
  Customers), Reports (From/To/Today, one-accent bar chart, lists instead of
  donuts, Parcel naming), Staff (Can log in / Stop login, no ID chips), Settings
  (plain section names and help text), Menu (Dish groups, Add dish, Today's
  prices, Selling/Not selling), Kiosk (no emoji or gradient category buttons).
  Removed remaining emoji in screens, toasts and printed receipts. Browser test
  selectors updated to the new wording; layout check now also covers inventory
  and customers. Fresh results: web tsc (tsconfig.app.json) and build passed;
  all 29 browser groups passed (../../.build-tools/browser_test_1795691917197).
  Reviewed 1440px screenshots of Dashboard, Reports, Customers, Staff, Stock and
  390px Menu. Not inspected: Kiosk, Login, Settings after the pass. Native
  installers not rebuilt. Next: client walkthrough on the real device.

- November 26 plain-language UI pass and customer features. Daily screens
  (Orders, Tables, Kitchen, Stock) use plain words, bigger tap targets, no emoji,
  sentence case, neutral stat cards. Takeaway is shown as "Parcel"; table states
  show as Free/Busy/Booked/Cleaning (API values unchanged). Fixed Tables showing
  "$" instead of "₹". New: leftover alert banner (ADMIN/MANAGER, 60 min before
  the next meal when tracked portions remain), Stock > Offers tab (offer price
  until end of day, used by POS/kiosk pricing; WhatsApp message opened via
  wa.me share so staff send it once to a customers group), Customers page
  (list with name/phone/area, group invite link, Insights: regular customers,
  most ordered dishes, bills per meal). Orders take an optional customer phone,
  which upserts the customer. Migration 20261126180000_customers_and_offers.
  Fresh results: API tsc, web tsc (tsconfig.app.json) and production build
  passed; all 29 browser groups passed (../../.build-tools/browser_test_1795690658908),
  including offer pricing, phone validation, visit counting and insights.
  Note: `tsc -p .` in apps/web checks nothing (references only); use
  tsconfig.app.json. Afterwards, on user request: backed up the local database
  (../../.build-tools/db-backups/pre-customers-offers-20261126-163044.dump, 35 tables
  listed), rebuilt the API, applied the migration and restarted on port 4000.
  /health returned 200; /api/customers and /api/inventory/leftovers returned 401
  without auth. Reports, Staff,
  Settings, Dashboard, Menu and Kiosk were not restyled. Screenshots of the new
  Customers and Offers screens were not inspected. Next: restyle the second-pass screens.

- November 26 inventory rework (client request: kitchen stock, food cooked,
  meal menus as separate sections). Replaced the Menu > Inventory dialog with a
  dedicated /inventory page with three tabs. Added migration
  20261126120000_stock_movements (low_stock_at, stock_movements audit log, and
  renames meal "Supper" to "Dinner" in existing dish data). Batches accept actual
  ingredient usage; POST /ingredients/:id/add was replaced by /ingredients/:id/stock
  (PURCHASE, WASTE, CORRECTION). Fresh results: API tsc and web production build
  passed. All 29 browser groups passed on an isolated schema
  (../../.build-tools/browser_test_1795689057096). The inventory group covers
  the new page, waste/correction and the movement ledger. Afterwards, on user request: stopped the local API, rebuilt it, backed up the local
  database (../../.build-tools/db-backups/pre-stock-movements-20261126-160506.dump,
  34 tables listed by pg_restore) and applied the migration with prisma migrate
  deploy. Restarted the API on port 4000 (log: ../../.build-tools/api-4000.log).
  /health returned 200, /api/inventory returned 401 without auth, and current-menu
  returned data. The desktop api-bundle schema copy was not refreshed and no
  screenshots of the new page were inspected. Next: open /inventory and enter real stock.

- November 26 ingredient inventory, prepared portions and timed menu: added
  Menu > Inventory, public /today-menu, the migration and stock transactions.
  Batch writes deduct recipes and preserve usage snapshots. Successful staff
  and kiosk orders deduct tracked portions. Voids leave portions out of stock
  until an admin/manager confirms an unpaid cancelled line. Existing dishes
  stay untracked until a batch is recorded. Timed menus activate when an admin
  or manager saves start times and can be assigned per dish.
- Fresh results: API and web production builds passed. All 29 Chrome regression
  groups passed with zero page errors on isolated PostgreSQL
  (../../.build-tools/browser_test_1795687646164/results.json). Covered ingredient
  deduction, insufficient stock, batch retry, concurrent last-portion sales,
  idempotent confirmed returns, four meal boundaries and current-menu filtering.
  First-run API integration and 21 auth tests passed in isolated schemas.
- Backed up the local database and checked the archive table of contents before
  applying the pending Main Kitchen and inventory migrations. Restarted the API
  and verified web, health and current-menu responses and inventory auth boundary.
  No restaurant stock, recipes or meal schedule were entered. Native installers
  were not rebuilt. Next: configure real ingredients, recipes and the schedule
  in Menu > Inventory, then verify a real service workflow.


- November 26 Menu layout fix: categories scroll with dishes below 1024px,
  remain pinned on desktop, and use a solid background. Shared header subtitles
  hide below 1024px and truncate at wider widths. Web build and all 28 browser
  groups passed. Checked category positioning at 390, 698, 768, and 1440px and
  visually inspected the 698px browser screenshot. Native builds were not rebuilt.
  Next: confirm the local fix at the original scroll position.

- November 26 local startup: launched the compiled API on port 4000 and Vite
  development web app on port 5173 using the existing PostgreSQL database. Both
  endpoints returned HTTP 200. No application edits or functional tests in this
  startup pass. Next: open http://localhost:5173/ and sign in.

- November 26 production readiness pass: fixed repeat order additions accepting
  unavailable menu items and persisting items separately from totals. Additions now
  share the advisory lock used by settlement and order status updates and recalculate
  totals in the same transaction. Added coverage for rejection without writes and
  concurrent additions. Updated the first-run runner's same-claim pairing expectation.
- Fresh verification: API and web builds passed. Chrome ran against Vite preview
  and isolated PostgreSQL: 28 regression groups, zero page errors
  (../../.build-tools/browser_test_1795681144013/results.json). Isolated first-run API
  integration and 21 auth tests passed, as did Main Kitchen, pairing retry, and printer
  diagnostics. A production-mode API smoke test verified migrations, health, no default
  staff, Main Kitchen, and the setup endpoint with and without an ephemeral test license.
- Release sign-off remains open. Razorpay/QR endpoints are mounted in the current
  API; verify release configuration prevents gateway use under the external-payment
  policy. No gateway calls were made. Windows installed runtime, physical Android
  pairing (no ADB device), physical kitchen and receipt output, WhatsApp delivery,
  and backup restoration remain unverified in this pass. Web lint and bundle warnings
  remain. Run auth tests only against an isolated schema because the suite clears all
  refresh tokens in its configured schema. Next: validate release-mode gateway policy
  and run the installed Windows/Android, printer, and recovery checks.


- November 21 portable mobile pairing: added opt-in LAN API mode on port 4410. Admin pairing now advertises the actual API port. Updated full ZIP and made an in-place launcher update ZIP. Verified LAN health, invite, request, approval and claim via HTTP from the host. Physical Android, Wi-Fi routing and firewall remain unverified. Next: pair a real phone on the same network.

- November 21 portable Windows demo: added a double-click launcher and packaged
  a dedicated bundled PostgreSQL cluster, Node/API, web build, menu photos and
  full fictional snapshot as ../../output/demo/Copper Leaf Bistro - Windows Demo.zip.
  First-run database restore, Chrome PIN login, decoding all 15 photos, Tables
  and Reports navigation, and PostgreSQL shutdown verified on this host.
  The launcher binds to loopback and saves demo edits in the extracted folder.
  Another physical PC and automatic browser opening remain unverified.
  Next: extract the ZIP and double-click START DEMO.cmd on the demo laptop.

- November 21 demo menu CSV: exported and verified 15 items across five categories.
  Settings imports menu fields only and creates new items. Add photos manually
  or use the full demo ZIP. CSV was checked against the importer contract without
  writing to an installed POS. Next: import once into the target demo menu.

- November 21 Copper Leaf Bistro demo: seeded an isolated PostgreSQL schema
  with 15 menu items, 10 tables, 4 staff, 3 active orders and 56 historical
  manual settlements. Demo runs on web port 5174 and API port 4100.
  Verified Chrome PIN login and Menu, Tables and Reports navigation. Checked
  authenticated settings, tables, order and payment endpoints and the demo-only
  archive table list. Restart and database transfer
  instructions: ../../output/demo/README.md. Archive restore and packaged
  Windows setup were not exercised. Next: use the web demo on the laptop.

- November 21 local web startup: launched the API on port 4000 and Vite on
  port 5173 with the existing PostgreSQL service. The web root and API /health
  returned HTTP 200. API startup initialized Main Kitchen. Browser launch was
  denied by the shell. No build or functional tests run. Next: open the web app
  at http://localhost:5173/.

- November 18 divider correction: `output/marketing/restaurant-pos-cream-orange-v6.png`
  replaces above-logo divider with balanced left/right line segments aligned to
  logo midpoint, per user clarification. Built-in imagegen edit; visually checked
  line placement and contact text. Prior versions preserved; no code/tests.

- November 18 poster divider: `output/marketing/restaurant-pos-cream-orange-v5.png`
  restores thin horizontal separator below phone and above centered company logo.
  Built-in imagegen edit; visually checked divider and contact text. v4 preserved.
  No application changes/tests. Next: user review/share artwork.

- November 17 footer alternative: `output/marketing/restaurant-pos-cream-orange-v4.png`
  centers MakeWise logo below phone, with website left/email right on one bottom
  row as requested. Built-in imagegen edit; visually checked layout/contact strings.
  v3 preserved for comparison. No application changes/tests. Next: user review.

- November 17 poster spacing refinement: `output/marketing/restaurant-pos-cream-orange-v3.png`
  adds space after Windows + Android, smaller phone typography and a separated
  two-column brand/contact footer. Taller portrait layout retains upper concept.
  Built-in imagegen edit; visually checked footer spelling, phone and spacing.
  Prior versions preserved, no app changes/tests. Next: user review.

- November 17 poster hierarchy revision: `output/marketing/restaurant-pos-cream-orange-v2.png`
  puts bold stacked RESTAURANT POS first and moves company logo to footer above
  website/email. User requested stronger product emphasis and spacing. Built-in
  imagegen edit; visually checked hierarchy, logo placement and contact details.
  Previous artwork preserved; no app code changes or tests. Next: user review.

- November 17 website-theme poster: user supplied cream/orange website-poster
  reference and confirmed https://www.makewise.co.in/. Created
  `output/marketing/restaurant-pos-cream-orange.png` with MakeWise logo, food/POS
  device visuals, demo CTA, phone and website/email footer. Built-in imagegen;
  visually checked contact spelling, copy and layout. Illustrative screens/logo
  rendering; no code changes or tests. Next: user review/share selected artwork.

- November 17 selected poster refinement: user chose original amber/food design.
  `output/marketing/restaurant-pos-amber-blended-logo.png` removes top logo panel,
  puts supplied ribbon emblem beside MakeWise Digital Solutions at bottom directly
  on navy background. Built-in imagegen edit; visually inspected placement, main
  copy and phone. Prior variants preserved. No code changes/tests. Next: user review.

- November 17 official logo: user supplied MakeWise logo; generated a branded
  four-design comparison sheet at `output/marketing/posters-with-makewise-logo.png`.
  Main text, phone and logo placement visually inspected. Built-in imagegen edit;
  logo rendered from reference, not a pixel-exact composite. Individual earlier
  poster PNGs preserved. No application changes/tests. Next: selected design can
  be finalized individually for publishing.

- November 17 poster variants: added clean teal, bold red and premium green PNGs
  in `output/marketing/`, with `variant-prompts.md` documenting built-in imagegen
  prompts. Visually checked all three for headline, features, demo CTA and correct
  phone number. Screens and brand marks are illustrative concepts. No app changes
  or tests. Next: choose campaign artwork and confirm preferred brand treatment.

- November 17 marketing: created `output/marketing/restaurant-pos-social-poster.png`
  using built-in image generation. Portrait social poster promotes Restaurant POS,
  orders/tables, kitchen tracking, bills/reports, Windows/Android and demo enquiries
  using the public business number in SupportPage.tsx. Visually inspected generated
  image: headline, feature labels, CTA and phone render correctly. Device screens
  are illustrative mockups, not application screenshots. No application changes,
  build or tests run. Next: owner review and share poster on social channels.

- November 16 Android exit fix: `exitApp` now uses Capacitor App.exitApp on Android.
  ExitConfirmModal is mounted in main.tsx alongside App so native login/startup
  early returns retain confirmation. Android Back dismisses open dialogs/menus,
  navigates inner pages (home fallback without history), and prompts at login/home.
  Exit failure remains visible and retryable; async listener cleanup handles StrictMode.
  Fresh check-mobile-exit.cjs passed simulated native login Back/cancel/repeated Back,
  menu exit/native call, failure/retry, navigation, overlay dismissal and cleanup;
  zero page errors. Web build, Capacitor sync and offline assembleDebug passed.
  APK signature verified; all 9 packaged web assets match dist. Delivery:
  .build-tools/releases/Restaurant-POS-mobile-exit-fix.apk (debug signed, 5,237,048 bytes).
  No ADB device connected; physical Android close/Back still needs device confirmation.
  Windows installer not rebuilt for this mobile fix. Next: install APK over the
  existing matching-signature app and check login Back and menu Exit on the phone.

- November 16 license compatibility check: existing vendor generator still emits
  RPOS2/Ed25519 licenses. Derived verification key from the current private vendor
  key material matched both latest bundled API configuration and the key embedded
  in release restaurant-pos.exe (fresh boolean comparisons; no key contents logged).
  Existing pos-license-generator.exe remains applicable with its unchanged adjacent
  license-secret.txt. No new license generated or compatibility test suite rerun for
  this check; no licensing behavior changed.

- November 16 mobile product images/print diagnostics: all five current public menu
  upload URLs returned HTTP 200 image/png over host LAN. Actual phone failing URL
  not observed; user reports all mobile sections affected. Added shared MenuImage
  for Orders, Menu/edit preview and Kiosk: failed native local-upload image loads
  recover via bounded Capacitor HTTP, then data URI; no native fetch for external
  hosts; failure state resets on URL changes. Chrome check-mobile-images.cjs passed
  all five live server photos under simulated blocked direct-image loads, missing-file
  fallback, URL-change recovery, external-host exclusion and normal browser loading;
  screenshot inspected, zero page errors. No phone connected over ADB; actual Android
  runtime remains unverified. Printer inventory only virtual queues; development
  configuration includes PDF/Fax, installed app printer-settings file not found.
  New kitchen-print-error helper provides saved-order confirmation and specific
  configuration/unavailable/timeout guidance; common virtual queues rejected for
  automatic kitchen tickets. test-kitchen-print-errors.cjs and API TypeScript passed,
  no physical jobs submitted. Fresh full browser suite passed 27/27, zero page errors:
  .build-tools/browser_test_1794844255984/results.json. Web, refreshed API sidecar,
  Windows executable/NSIS and Android assembleDebug builds passed (existing warnings).
  APK signature verified and 8 packaged assets match current dist. Delivery copies:
  .build-tools/releases/Restaurant-POS-mobile-images-fix.apk and
  .build-tools/releases/Restaurant-POS-images-printer-fix-setup.exe. APK is debug signed;
  source artifacts also updated at their usual Android/desktop build paths. Next:
  install both, verify images on physical phone and configure a real kitchen printer.

- November 16 MiroFish evaluation/application testing: cloned public MiroFish source
  to ignored .build-tools/MiroFish (revision 7657031). No SKILL.md; it is a standalone
  prediction engine, not a Codex skill/POS testing framework. Python runtime and its
  LLM/Zep environment credentials unavailable; no skill install or simulation run.
  POS testing instead: 27/27 real Chrome browser groups passed, zero runtime errors,
  plus isolated Main Kitchen and pairing-retry API checks and simulated native mobile
  pairing checks passed. Browser runner aligned with current receipt, queue printing,
  staff navigation, public kiosk, Reports and Main Kitchen behaviors; no production
  code changes in this task. Temporary schemas cleaned up. Fresh report and artifact
  pointers: ../testing/2026-11-16-validation.md. Hardware/native phone Wi-Fi and actual
  printer/WhatsApp remain unverified. No build regenerated in this testing task.

- November 16 mobile pairing repair: Already paired no longer repeats a potentially
  hanging setup request; opens PIN login immediately with visible button styling.
  Added restaurantConnection.ts: native Capacitor HTTP for bootstrap/pairing, bounded
  deadlines, useful LAN-address/connection errors; manual Connect uses same health
  check. QR health preflight, editable address/Retry, same-claim retry, resilient
  approval polling, Stop waiting and unmount/camera cleanup added. API pairing request
  is idempotent only for same claim on unexpired pending/approved invitation.
  API TypeScript + web production build passed. Isolated PostgreSQL HTTP test
  scripts/test-pairing-retry.cjs passed same-claim retry and rejected different claim,
  expired/claimed invitations; test schema removed. Chrome .build-tools/check-mobile-
  pairing.cjs passed simulated native-mode PIN navigation, scan, timeout/retry,
  corrected address, response loss, temporary disconnect, approval and hard timeout;
  camera/network transport simulated, actual phone Wi-Fi/scan unverified. Screenshot
  inspected. Host has physical LAN 192.168.1.39 and virtual adapters; server observed
  listening on all interfaces at port 4000. Existing Public-profile Node firewall
  allowances include installed POS node.exe; no firewall changes made. Exact phone
  QR address and network path not observed. Android assembleDebug --offline passed;
  APK signature verified and all 8 packaged web assets match current dist. APK at
  apps/web/android/app/build/outputs/apk/debug/app-debug.apk (debug signed).
  Refreshed API sidecar, Windows executable and NSIS installer builds passed.
  Installer: apps/desktop/src-tauri/target/release/bundle/nsis/Restaurant
  POS_1.1.7_x64-setup.exe (73.42 MiB). Do not claim physical phone pairing verified
  or network cause confirmed. Next useful check: install both and scan a fresh LAN
  QR; if unreachable, verify /health from the phone browser on the same network.

- November 16 updated Android APK: rebuilt current web assets, Capacitor sync android
  passed, Gradle assembleDebug --offline succeeded with local Java 21/SDK/cache.
  Artifact apps/web/android/app/build/outputs/apk/debug/app-debug.apk (4.99 MiB),
  version 1.1.7/code 8, debug signed. apksigner verification passed; all 8 packaged
  web assets byte-hash match current dist output. Contains latest menu/staff/report,
  receipt WhatsApp text and Main Kitchen selector changes. Backend default routing
  and migration require latest Windows/API server; APK does not embed the backend.
  Physical Android install/runtime not verified. Existing build warnings remain.

- November 16 default station: Main Kitchen preselected in menu form; removed
  unrouted option. API create/import and null/empty station updates use Main Kitchen,
  omitted update preserves existing assignment. Shared helper creates/reactivates
  Main Kitchen with transaction lock; startup repairs missing assignments. Migration
  20261116000000_default_main_kitchen backfills legacy nulls without moving assigned
  items. Main Kitchen cannot be renamed/deactivated/deleted; deleting other stations
  transactionally moves items to Main Kitchen. API TypeScript and web production
  build passed. Isolated PostgreSQL test scripts/test-main-kitchen.cjs passed
  concurrent defaults, override/preservation, migration, CSV import, default protection,
  station deletion and actual station order queries; test schema cleaned up. Chrome
  .build-tools/check-main-kitchen-ui.cjs passed default/override form submission with
  browser fixtures and no page errors. Refreshed API sidecar, migration bundle,
  Windows release executable and NSIS installer builds passed (existing warnings).
  Latest installer: apps/desktop/src-tauri/target/release/bundle/nsis/Restaurant
  POS_1.1.7_x64-setup.exe (73.42 MiB). Actual installed runtime not verified.

- November 16 menu card UI: OrdersPage uses container-width adaptive grid instead
  of viewport-based fixed column count; min card width 210px or available panel.
  Price/day-rate group and full-width Add/quantity controls have separate rows;
  top image badges wrap. Web production build passed with existing warnings.
  `.build-tools/check-menu-cards.cjs` passed local Chrome fixture checks at
  390/768/1280/1536px, including variable/day prices, large amounts, sold-out badges,
  Add/increase/decrease and no page errors. Desktop screenshot visually inspected.
  Fixtures were browser-only, no orders created. Windows release executable and
  NSIS installer build passed with existing warnings. Updated installer including
  menu, staff and report UI fixes: apps/desktop/src-tauri/target/release/bundle/nsis/
  Restaurant POS_1.1.7_x64-setup.exe (73.41 MiB). Install/runtime not verified.

- November 16 local verification/staff UI: fixed StaffPage nested flex sizing so
  long device identifiers/names truncate within cards without overlapping adjacent
  cards or their options buttons; title tooltips retain full text. Added accessible
  options-button names. `.build-tools/check-reports-staff.cjs` passed Chrome checks:
  Reports with live local API returning HTTP 200; Cash/Card/UPI-only display;
  synthetic Wallet/Split entries omitted from chart rows/count; synthetic long staff
  names/emails contained at 390/768/1280px; tooltips and options menu usable; no page
  errors. Screenshots visually inspected. Fixtures existed only in browser responses,
  not database writes. Port 4000 rejected test auth, so used local development API
  on 4001 with existing development DB; web runs on 5173. Production web, native
  release executable and NSIS installer build all passed (existing warnings remain),
  reusing current API sidecar and vendor verification key. Latest installer including
  Reports and staff fixes: apps/desktop/src-tauri/target/release/bundle/nsis/Restaurant
  POS_1.1.7_x64-setup.exe (73.42 MiB). Install/runtime of this build not verified.

- November 16 Reports: removed Wallet/Split categories from payment chart and
  legend in ReportsPage.tsx. Chart segments and count use Cash/Card/UPI only.
  Backend categories, historical records and overall revenue calculations retained.
  Web production build passed with existing bundle/import warnings; focused source
  review confirmed no Wallet/Split UI categories remain on ReportsPage. No new tests
  or browser checks for this small display change. Desktop/APK not rebuilt for it;
  latest installer above/below predates this Reports change. Next useful step:
  include the report change in the next desktop release.

- November 16 installation recovery: NSIS update paused on pg-bundle/bin/icudt67.dll.
  Confirmed six embedded postgres processes running from installed POS path although
  POS process was absent. Gracefully stopped only that cluster with its installed
  pg_ctl stop -m fast -w; command reported server stopped. User must now Retry the
  paused installer; install completion not observed. Existing app shutdown cleanup
  is best-effort and installer has no database shutdown hook, so update interruption
  can leave embedded DB locking bundled libraries. Next useful fix: graceful,
  installation-scoped database shutdown before NSIS replaces files. Do not kill
  all postgres processes or remove pgdata; separate development service must remain.

- November 16 latest WhatsApp revision: user explicitly selected typed-number text
  bill after rejecting multiple controls/image workflow. ReceiptModal now shows
  number input and single readable Send to WhatsApp button (+ Print). Removed image
  download/share/copy and empty-chat actions. Validates number, adds India prefix
  for 10 digits, opens populated bill via existing desktop/browser URL bridge.
  kitchenTicket text helper now uses readable lines, not aligned code block.
  Native image share code retained but no longer used by this receipt UI.
  Web build passed with existing warnings. `.build-tools/check-whatsapp-text.cjs`
  passed browser/native URL payload checks (native handler mocked), invalid-number
  blocking, no downloads/page errors, and full bill contents. Narrow layout visually
  inspected in light/dark themes. Settlement instructions updated to match. Native
  release executable and NSIS installer builds passed. Latest installer (73.42 MiB):
  apps/desktop/src-tauri/target/release/bundle/nsis/Restaurant POS_1.1.7_x64-setup.exe.
  Rebuild used existing sidecar and vendor verification key through local helper
  .build-tools/rebuild-desktop-ui.cjs; no API restart was needed. No real
  WhatsApp message sent. Current checks use mocked external opener; receiving chat
  population still needs verification in installed WhatsApp.

- November 16 Windows WhatsApp: added native Tauri `share_receipt_image` bridge in
  apps/desktop/src-tauri/src/receipt_share.rs and ReceiptModal Share with Windows.
  Supplies PNG as Windows storage item and bitmap; no manual download/file chooser.
  Images are staged in app cache; files older than 24h expire on subsequent shares.
  Requires WhatsApp registered as Windows share target; recipient selection and Send
  remain in WhatsApp. Does not target typed number or claim delivery. Browser paths
  retained. Web build and production Rust executable build passed; existing warnings
  remain. Rust receipt payload test 1/1 passed with compile-only test public key.
  Chrome regression passed PNG export and mocked desktop/base64 bridge, clipboard,
  share menu and number URL; no implicit downloads. WhatsApp not found in current
  user Appx inventory; actual Windows panel/WhatsApp handoff remains unverified.
  API restarted and /health returned 200 after briefly stopping it for Prisma build.
  Installer packaging initially blocked by NSIS network access; escalated bundle-only
  retry succeeded. Updated 1.1.7 installer (73.42 MiB):
  apps/desktop/src-tauri/target/release/bundle/nsis/Restaurant POS_1.1.7_x64-setup.exe.
  Bundler warned binary bundle-type marker already patched on retry; installer
  generation succeeded. Next: install and verify Windows panel/WhatsApp image handoff
  on admin computer. No actual messages sent and delivery is not verified.

- November 16 follow-up: restored WhatsApp number entry when receipt sharing opens.
  Validated number opens wa.me chat (10 digits default to India). Supported file
  sharing opens OS share menu; otherwise Copy receipt image writes PNG to clipboard.
  Downloads occur only through explicit Download image. Neither supported method
  preselects a recipient and attaches the image in one step; desktop paste remains
  manual. Unavailable clipboard/share APIs show instructions instead of downloading.
  Web build passed with existing warnings. Chrome regression passed for PNG export,
  number-to-chat URL, no implicit downloads, and clipboard/share branches with
  simulated APIs; no WhatsApp messages sent. Actual OS/WhatsApp handoff unverified.
  APK/installer not rebuilt.

- November 16: ReceiptModal WhatsApp action now prepares a PNG of the rendered
  receipt, then shares the file using the device share menu (customer chosen there).
  Unsupported file sharing downloads the PNG for manual attachment. Settlement no
  longer auto-opens a text WhatsApp bill; it directs staff to receipt image sharing.
  Capture helper: apps/web/src/lib/receiptImage.ts, computed styles plus SVG/canvas,
  no new dependencies. Web build passed with existing bundle warnings. Chrome
  regression exported/decoded PNG with no page errors; image visually inspected.
  Actual WhatsApp sending, Android WebView file sharing, long-receipt limits and
  physical devices remain unverified. APK/installer not rebuilt.

- Fixed post-settlement receipt crash: confirmation now normalizes Prisma Decimal
  strings before passing payment to receipt/WhatsApp; ReceiptModal also normalizes
  incoming payments. Receipt totals retain full bill plus tip during partial settlement.
  Web production build passed (existing bundle warnings remain). Chrome regression
  `.build-tools/check-settlement-receipt.cjs` passed with string payment values,
  partial payment and tip, with no browser errors. No real payment records changed
  by this check. Full settlement UI/device retest remains the next useful check;
  APK/installer not rebuilt.

- Printers, Support and About moved out of desktop sidebar and mobile main drawer
  into header More options (three-dot menu). Printer role restrictions retained.

- Printing requirement revised: server stores separate kitchen/receipt printer names
  in uploads/printer-settings.json. Order creation (staff and kiosk) and add-items
  controllers submit automatic kitchen tickets from the Windows server. Additional
  item ticket filters previously existing item IDs. Failures notify connected clients.
  Admin/browser socket auto-print removed in favor of order notifications.
  Settlement auto-receipt printing removed; ReceiptModal Print uses receipt queue.
  WhatsApp remains optional prepared-message sharing. Physical printer output and
  server interruption recovery remain unverified. No durable print job queue yet.

- Provider details configured as Make Wise Digital Solutions, support email and
  Indian phone supplied by user, with build-time overrides.
- Added authenticated Windows server printer listing and print endpoint using
  installed drivers and .NET PrintDocument. Printers page saves per-client choice
  and provides explicit test print. Kitchen/seat print helpers and receipt printing
  use saved queue, settlement submits an automatic text receipt. Printer text uses
  Windows driver paper settings. Web build and API TypeScript passed during work.
  Installed-printer enumeration succeeded (only virtual printers present here).
  Physical output, pagination, and device integration remain unverified. Direct
  Android USB/Bluetooth transport remains pending. Browser/mobile clients can send
  explicit prints through Windows server; mobile auto kitchen printing stays disabled
  to avoid duplicates. Installers/APK have not been rebuilt for these changes.

- Added Support and About routes plus mobile/desktop navigation for all staff roles.
  Provider details use VITE_SUPPORT_PHONE, VITE_SUPPORT_EMAIL and
  VITE_DEVELOPER_NAME (apps/web/.env.example). Feedback intentionally excluded.
  TypeScript build passed. Actual provider contact details requested, pending.
- Printer investigation: current kitchenTicket.ts uses browser print dialog;
  mobile auto-print is disabled in AppShell. No native saved-printer transport is
  implemented. User requested initial selection then silent printing over USB,
  Wi-Fi or Bluetooth. Printer model and Windows-vs-Android printing host requested;
  native implementation remains pending, do not claim silent printing is complete.

- Repeat ordering: selecting an occupied table now exposes a customer bill dropdown.
  Staff can select an active bill (number, guest, seats) or create a new group.
  Existing-bill submission calls the add-items endpoint and retains bill/table/seat
  reservations; it bypasses new-group occupancy checks. New items go to kitchen via
  existing backend status/broadcast behavior. Web TypeScript passed; physical and
  end-to-end verification of this new flow remains pending.

- Mobile image investigation: relative uploads already used configured API origin,
  but legacy absolute LAN upload URLs retained stale desktop IPs. Resolver now
  rebases local/LAN upload URLs onto current server, handles relative uploads and
  backslashes, and preserves query strings. External image hosts remain unchanged.
  Order image element resets on URL changes/successful reload instead of remaining
  hidden after a previous failure. Exact failing device URL was not observed;
  physical mobile image loading still requires verification.

- Table drawer header reserves close-button space and wraps status onto another
  line on narrow screens to avoid overlap with the Occupied badge.

- Whole-table seat selection normalizes to no split seat assignments on new orders;
  Tables hides per-seat settlement when assigned seats cover table capacity, including
  historical orders. Settlement callbacks now open ReceiptModal with returned payment.
  Optional customer WhatsApp number on confirmation opens prepared bill after settlement;
  user must tap Send in WhatsApp. No unattended WhatsApp delivery service is configured.

- Mobile ordering UX: Orders is the single staff entry point; authenticated kiosk,
  customer and order aliases redirect to Orders and duplicate sidebar link removed.
  Public self-service kiosk remains available when unauthenticated. Orders opens
  on table/seats; mobile categories use a dropdown; menu has a review/total action.
  Table, seat and item content share one scrolling region with action footer outside
  it. Shell uses dynamic viewport height. Final web production build passed and
  assets synced to Android. Physical mobile verification pending.

- Built standalone Windows license generator with `cargo build --release --offline`.
  Ready-to-use vendor EXE: `.build-tools/vendor-tools/pos-license-generator.exe`.
  It reads the existing adjacent private `license-secret.txt` used by the desktop
  release builder. Keep both together privately; distribute only generated licenses.
  Two signature/expiry/tampering compatibility tests passed against the desktop
  verifier with a dedicated test key. Generator prompts for name, email, expiry,
  device count and writes a license text file. No machine ID prompt is required.

- Built Android version 1.1.7 (versionCode 8) using Java 21 and local Android SDK.
  Artifact: `apps/web/android/app/build/outputs/apk/debug/app-debug.apk`.
  Gradle `assembleDebug --offline` succeeded. This is debug signed for installation,
  not a store release signed with a publisher key.
- Built Windows version 1.1.7 x64 through `npm.cmd run build:desktop`.
  Installer: `apps/desktop/src-tauri/target/release/bundle/nsis/Restaurant POS_1.1.7_x64-setup.exe`
  (73.41 MiB). Native executable: `apps/desktop/src-tauri/target/release/restaurant-pos.exe`.
  First installer attempt failed on NSIS network access; approved retry succeeded.
- API TypeScript and web production build passed in the preceding session.
- API authentication suite: 21/21 passed after test fixture PIN changed from 1234
  to 2468 to avoid collision with existing staff. This is not database-independent;
  consider isolated fixtures and duplicate-PIN regression coverage in future work.
- Removed extra EOF whitespace from a bundled migration.
- Created repository memory and startup instructions at the user's request.

## Dated prior evidence

`TEST-RESULTS.md` records 27 browser test groups passing on 2026-11-14 against
production web assets and an isolated PostgreSQL schema, with zero runtime errors.
It covers roles, first run, menu, tables, kitchen, settings, receipts, kiosk,
manual settlement, reports and pairing. Treat this as saved evidence, not tests
rerun during the memory-writing task.

## Remaining limitations

- Web production bundle is about 1.646 MB minified / 445 KB gzip. Vite warns about
  size and mixed static/dynamic imports of order.service.ts.
- Frontend lint warnings remain; do not describe lint as warning-free.
- Native desktop startup/shutdown, physical printer output, Android execution,
  camera QR scanning, WhatsApp delivery and store signing have not been verified
  by the build task. Successful compilation does not establish production readiness.
- Test runner uses forceExit; open handle diagnosis remains worthwhile.
- Payment history is inconsistent across older conversation and newer code:
  manual settlement was added in later work; Razorpay routes/service still exist.
  Verify mounts and call sites before interpreting which endpoints are active.
- Extensive uncommitted changes exist. Preserve them and review focused diffs.

## Build and test entry points

- API: `npm.cmd --prefix apps/api run build`; tests: `npm.cmd --prefix apps/api test`.
- Web: `npm.cmd --prefix apps/web run build`; lint: `npm.cmd --prefix apps/web run lint`.
- Desktop: `npm.cmd run build:desktop` uses `apps/desktop/scripts/build-release.cjs`.
  This generates API sidecar assets and supplies the public license verification key.
- Android: build web, run `npx.cmd cap sync android` in apps/web, then gradlew.bat
  assembleDebug in apps/web/android. Local Java: `.build-tools/java21/jdk-21.0.13+9`;
  SDK: `D:/android studio`; Gradle cache: `.build-tools/gradle`.
- Browser suite: `npm.cmd --prefix apps/api run test:browser`; read TEST-RESULTS.md
  and runner requirements before execution. Use isolated database schemas.

## Next useful work

Verify generated APK and installer on devices; then address bundle splitting,
remaining runtime-related lint warnings and reproducible isolated test fixtures.
Read relevant current code before editing; no further behavior changes were made
as part of writing this memory.
