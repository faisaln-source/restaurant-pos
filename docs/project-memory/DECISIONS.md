# Decisions and change history

## Product direction

- 2026-11-26 inventory: deduct recipe ingredients when staff record a kitchen
  batch. The first batch enables prepared-portion tracking for that dish. Deduct
  tracked portions when an order or addition is accepted, independently of manual
  settlement. User confirmed that cancelled prepared portions require staff
  confirmation before release to sellable stock. Admin/manager can confirm an
  unpaid cancelled line once. Meal selection uses the restaurant timezone and
  editable start times. Existing dishes work all day until their periods and the
  schedule are configured.

- 2026-11-16 printing diagnostics: automatic kitchen tickets reject known interactive
  PDF/XPS/OneNote/Fax queues rather than wait for hidden destination dialogs. Order
  save remains successful; show actionable printer reason. Station assignment and
  physical printer routing remain separate; explicit receipt printing is unchanged.

- 2026-11-16 pairing repair: mobile bootstrap/pairing uses bounded native HTTP,
  with retryable connection UI. Already paired navigates directly to PIN entry;
  this is UI navigation only, server authentication/licensing remain enforced.
  Retrying accepted request requires the same secret claim; invitations remain
  single-device and expiry-checked.

- 2026-11-16: user requires Main Kitchen as default for menu items; administrators
  may select a different station. Remove unrouted selection, fill legacy missing
  assignments and enforce fallback in API/import. Protect default availability;
  deleting another station reassigns its items to Main Kitchen rather than null.

- 2026-11-16: user requests removing Wallet and Split options from Reports for the
  current product state. Hide those payment chart/legend categories without removing
  historical records, backend support or changing settlement behavior.

- 2026-11-16 latest: user rejected multiple WhatsApp/image/download buttons and
  explicitly chose "Open typed number with a text bill" when offered image sharing
  with recipient selection versus number-targeted text. ReceiptModal uses one Send
  to WhatsApp action plus number; opens populated chat, user presses Send there.
  Supersedes image-first receipt UI below. Preserve native bridge code, now unused.

- 2026-11-16 desktop follow-up: admin uses installed WhatsApp Windows app. Add native
  Windows Share bridge to Tauri POS, supplying receipt image directly rather than
  manual download/attachment. Do not imply typed-number targeting or automatic send;
  recipient selection and Send remain in WhatsApp. Business API remains deferred.

- 2026-11-16 follow-up: user defers Business API sending and requires number entry
  plus usable client sharing. Restore number-to-chat action and copy-image fallback;
  download only on explicit request. This replaces the automatic download fallback
  described below. Browser sharing cannot select recipient and attach local PNG
  together; explain remaining manual paste/recipient selection in the receipt UI.

- 2026-11-16: User requires WhatsApp bill appearance to match the application
  receipt. Use a receipt image instead of aligned text for ReceiptModal sharing.
  Device share menu chooses recipient; unsupported browsers download for attachment.
  This supersedes automatic prepared-text sharing after manual settlement.

- User clarified printer routing: kitchen orders print automatically at kitchen,
  admin receives order notifications/history. Final customer bill printing is
  optional from admin receipt view, with separate kitchen and receipt printers.
  Route kitchen jobs from server so mobile order placement needs no desktop browser.

- Mobile ordering consolidation: use Orders for staff because it supports seat
  assignment and split bills. Remove duplicate staff kiosk navigation and redirect
  authenticated kiosk URLs. Preserve public customer self-ordering. Mobile sequence
  starts at table/seats, then menu, then review/send with reachable action footer.

- User requires restaurant POS supporting web, Android APK and Windows EXE.
- User explicitly removed Razorpay payment collection: payments happen outside POS;
  POS displays bills. Never equate manual payment confirmation with processing money.
- Later existing work introduced manual settlement records and confirmation for
  cashier/admin flows, partial seats, reports and table release. The November 14
  test record covers this. Preserve current work and surface any conflict with the
  bill-only direction before redesigning the workflow.
- User supplied a dark receipt reference with restaurant header, order/date/table/
  server, item quantity/amount columns, tax/total and footer. WhatsApp plain text
  has formatting limitations; visual/device fidelity needs actual verification.
- User wants continuity across sessions without repeatedly explaining features.
  Repository documents and root startup instructions are the chosen persistence
  mechanism. They must be maintained as part of future changes.

## Historical milestones

- Initial fixes: route authorization, server-side payment amount checks, receipt
  totals, report filtering, production secrets/default credentials and build config.
- Earlier session removed payment modal entry points and payment route mounting.
  These earlier claims are superseded where later source differs.
- November 14 existing work added device pairing, seat reservations, restaurant
  settings, manual settlement, public-key licensing, backup/browser tooling,
  role restrictions, responsive fixes and refresh-token concurrency fixes.
  Detailed outcomes are in TEST-RESULTS.md.
- November 15 resumed validation: API type check and web build passed; PIN fixture
  collision fixed; authentication tests 21/21 passed.
- November 15 release artifacts: Android debug APK and Windows NSIS installer 1.1.7
  built successfully. Physical-device installation/runtime not verified in task.

## Maintenance rules

When a decision changes, append its date and replacement behavior rather than
silently erasing history. Link to implementation or test evidence. Do not infer
removed features solely from unused filenames or old assistant messages. Record
test limits and remaining uncertainty alongside success claims.

## 2026-11-26 Offer broadcasts go through a WhatsApp group

The client wants leftover-food offers sent to all customers. The user chose a
WhatsApp group (or channel) over the paid WhatsApp Business API: the app writes
the message and opens WhatsApp once; staff pick the group and press Send.
Customers join via an invite link stored in Customers. Automatic sending would
need a Meta business account, approved template and per-message fees, and was
not built.

## 2026-11-26 Plain-language UI for a non-technical owner

The user asked for screens a person with little formal education can use, in
English only. Use plain words (Parcel, Free/Busy/Booked, Food to cook), large
tap targets (44px+, 56px for main actions), icons paired with words, no emoji.
Daily screens were done first; Reports, Staff, Settings and Dashboard follow.
