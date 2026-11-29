# PatchRetire 0.1

Offline Node 24 ESM evaluator. Run `node bin/patchretire.js --input fixtures/demo.json` or `npm test`. No dependencies.

Input schemaVersion 1 supplies local and upstream revisions, optional nonempty patchId fingerprints, relative forward-slash paths, nonempty criteria with unique IDs and descriptions, and typed evidence observations. Evidence statuses are PASS, FAIL, SKIPPED and UNKNOWN. Only observations for the exact upstream revision count. Conflicting statuses leave a criterion uncovered. Reasons retain missing, conflicting and observed statuses separately. Arrays in results use stable sorted criterion IDs and paths.

Equal fingerprints produce EXACT_PATCH without implying coverage. Otherwise full coverage produces BEHAVIOR_COVERED, a subset PARTIAL, path overlap OVERLAP_ONLY, and no evidence UNKNOWN. Fingerprints are caller supplied; paths are only leads. Issue closure has no effect. No comparison execution or automatic retirement occurs.

CLI accepts explicit UTF-8 JSON files up to 1 MiB. Valid evaluations exit 0, invalid input or usage exits 2, unexpected failures exit 1. Diagnostics are static and do not echo rejected input. The demo is synthetic Pstack-style evidence, not live verification.
