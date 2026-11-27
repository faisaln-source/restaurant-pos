# POS validation — 16 November 2026

Requested during evaluation of https://github.com/666ghj/MiroFish.

## Results observed in this run

- `npm.cmd --prefix apps/api run test:browser`: **27 browser test groups passed**,
  exit code 0, **zero browser runtime errors**. Installed Chrome driven by Playwright,
  local Vite server, real Express API and temporary PostgreSQL schema.
- `node scripts/test-main-kitchen.cjs` in apps/api: passed concurrent default station
  creation, explicit station selection/preservation, legacy migration, CSV import,
  default protections, deletion reassignment and real station order queries.
- `node scripts/test-pairing-retry.cjs` in apps/api: passed same-claim retries;
  different claims, expired invitations and claimed invitations rejected.
- `.build-tools/check-mobile-pairing.cjs`: passed immediate PIN navigation, failed
  connection/address correction, response-loss retry, temporary disconnect recovery,
  approval and request deadline in simulated native mode. No browser runtime errors.

Browser coverage includes setup/login/roles, menu/categories/prices/photos, tables,
restaurant settings, kitchen preparation/handoff/stations, full and seat settlement,
receipts, recorded payments/reports, staff management, public kiosk, QR generation,
order cancellation, persistent settings and mobile/desktop overflow checks.

Raw browser results and screenshots:
`.build-tools/browser_test_1794843270906/results.json` and adjacent PNGs.
Temporary test schemas were removed. Test fixtures did not modify restaurant records.

## Runner maintenance

Updated existing browser runner for current implemented behavior: close the
post-settlement receipt before navigation; verify receipt queue text through an
intercepted print endpoint; staff navigation has no kiosk link; public kiosk runs
in an unauthenticated context; payment chart excludes Split; station item selector
is scoped because Main Kitchen is now always present. Added deletion reassignment
assertion. Earlier attempts stopped on these outdated runner assumptions.
No production application behavior changed in this testing task.

## Limits

Physical printer output was not tested. Automatic test orders logged that their
isolated kitchen printer was unconfigured; explicit receipt print payload was
intercepted so no physical job was submitted. Actual Android camera, Wi-Fi routing,
native HTTP transport, installed application runtime and WhatsApp sending remain
unverified by this run. No build, APK or installer was regenerated in this task.

## MiroFish inspection

Downloaded source to ignored `.build-tools/MiroFish`; inspected revision `7657031`.
No `SKILL.md` was present anywhere in the checkout outside Git internals. It is a
standalone prediction/social simulation engine, not a Codex skill or a POS browser
test framework. It was not installed as a skill or used for the results above.
Its backend requires Python 3.11/3.12, uv and configured LLM/Zep API credentials;
no Python runtime or those environment credentials were found in this environment.
No MiroFish simulation or external LLM/Zep request was run. Source README and
backend/pyproject.toml are authoritative for its setup requirements.

## Later image-loading and printer-diagnostic follow-up

After adding MenuImage and kitchen printer error classification, a fresh full run
again passed **27/27 browser groups**, exit code 0 and zero page errors. Artifacts:
`.build-tools/browser_test_1794844255984/results.json` and adjacent screenshots.
`check-mobile-images.cjs` also recovered all five current live server photos when
direct image requests were deliberately blocked, verified missing-image/changed-URL
behavior and ordinary browser loading. The native bridge was simulated in desktop
Chrome; actual Android rendering is still pending device verification.
`test-kitchen-print-errors.cjs` passed configuration, virtual queue, unavailable and
timeout messaging checks; no physical print job was submitted.
# Android Exit / Back follow-up

- `node .build-tools/check-mobile-exit.cjs`: PASS, zero page errors. Actual App
  native unauthenticated branch rendered with global exit coordinator. Checked
  login Back prompt, cancel, repeated Back dismissal, in-app exit event/native exit
  dispatch, rejected native exit/retry, inner-route history/home fallback, open
  Radix dialog dismissal and StrictMode asynchronous listener cleanup.
- Test harness stubs the Android bridge; it does not finish a real Android Activity.
  Fixed harness bootstrap matching to suppress the existing app root before mounting
  its test root (otherwise duplicate global handlers created an unrelated portal).
- Fresh web production build and Capacitor Android sync passed; offline Gradle
  assembleDebug passed. Existing chunk-size/dynamic-import/flatDir warnings remain.
- APK signature verification passed; 9 assets/public files matched dist SHA256.
  Delivery `.build-tools/releases/Restaurant-POS-mobile-exit-fix.apk`, debug signed,
  5,237,048 bytes. No connected ADB devices; real phone Back/exit remains unverified.
  No Windows build or full browser suite rerun for this focused change.

