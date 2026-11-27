# Project continuity

Before working in this repository, read `docs/project-memory/INDEX.md` and
`docs/project-memory/STATE.md`. Read the linked feature and decision records
relevant to the task. These records supplement the source code; verify facts
against the current implementation before changing behavior.

After meaningful work, update STATE.md with what changed, verification actually
performed, outstanding issues, and the next useful step. Update FEATURES.md when
behavior changes and DECISIONS.md when a product or architectural decision changes.
Distinguish implemented, tested, historically reported, and planned behavior.
Never claim a build or test was run merely because an older record says it passed.

Preserve existing uncommitted work. This repository currently contains extensive
changes across API, web, Android, desktop, and licensing. Do not revert them as cleanup.
Never store credentials, tokens, private signing keys, or database contents in memory
documents. Refer to the location/purpose of secret material without its contents.

Product constraint: payment collection happens outside POS. Manual confirmation or
settlement records must not be confused with gateway capture. Razorpay code remains
in the repository; do not reactivate or remove flows merely from an old chat summary.

Keep memory concise and linked to authoritative files. Record uncertainty explicitly.
