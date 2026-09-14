# 24 — Validate scale and release supported hosts

**Status:** In progress — traceability, the 1M-message stress workload, the PDF scale matrix, the local v1 feature gate ([v1-gate.md](../validation/v1-gate.md)) and the release page are done; the first-usable, compelling-migration and semantic-enabled gates, the release-host matrix, and the acceptance criteria remain open

**Workstream:** Release gates — core, migration, and semantic milestones

**Depends on:** [01](./01_prove_universal_storage.md)

## Outcome

Produce evidence-backed release candidates for supported web/desktop hosts, with separate completion gates for the usable core, compelling migration product, and semantic-search build.

## Product references

- [6. Deployment architecture](../product.md#6-deployment-architecture)
- [94. Onboarding](../product.md#94-onboarding)
- [103. Track A — Product Core](../product.md#103-track-a--product-core)
- [104. Track B — Historical Import](../product.md#104-track-b--historical-import)
- [105. Track C — QuixiEmbed](../product.md#105-track-c--quixiembed)
- [106. Track D — Documents](../product.md#106-track-d--documents)
- [107. First usable build](../product.md#107-first-usable-build)
- [108. First compelling migration build](../product.md#108-first-compelling-migration-build)
- [109. Semantic-search build](../product.md#109-semantic-search-build)
- [110. Release/platform risks](../product.md#110-releaseplatform-risks)
- [111. Storage stress tests](../product.md#111-storage-stress-tests)
- [112. Semantic-search stress tests](../product.md#112-semantic-search-stress-tests)
- [113. QuixiEmbed benchmarks](../product.md#113-quixiembed-benchmarks)
- [114. PDF stress tests](../product.md#114-pdf-stress-tests)
- [115. V1 success criteria](../product.md#115-v1-success-criteria)
- [116. Product-core success criteria](../product.md#116-product-core-success-criteria)
- [117. QuixiEmbed success criteria](../product.md#117-quixiembed-success-criteria)
- [118. Explicit v1 non-goals](../product.md#118-explicit-v1-non-goals)

## Tasks

- [x] Create a traceability checklist mapping product success criteria to completed plans, automated scenarios, manual host checks, benchmark reports, and known limitations. [traceability.md](../validation/traceability.md) maps every §115, §116 and §117 criterion to its plans, retained scenarios, host checks, benchmark reports and known limitations (dated 2026-09-12).
- [ ] Run the first-usable gate once plans 01–03 and 05–09 are complete: local storage, two providers, chat/history, FTS, and portable export. Do not wait for embedding optimization.
- [ ] Run the compelling-migration gate after plans 04, 10, and 11: import existing history, import incrementally, inspect compatibility, and continue with another provider.
- [x] Complete the local v1 feature gate with plans 12–14 and 23, including compare/critique, onboarding/themes/accessibility, documents, and recovery. OCR remains optional. — [v1-gate.md](../validation/v1-gate.md) (2026-09-14): the consolidated run passes on the current tree in both engines — shared application 101 checks/engine, onboarding 8, documents 16, Quixi Doctor/storage health 19, plus the switching (89), summaries (31), migration (4), preferences (12), startup recovery (4) and document storage (38) suites. Exclusions recorded explicitly: the human screen-reader session, live providers, the semantic-enabled gate (separate task), other hosts, and official provider captures.
- [x] Run storage/import stress workloads at 100k threads, 1M+ messages, and 10–50 GB attachments. Measure startup, migration, quota failure, concurrent tabs, interrupted writes, export, and restore without archive-wide materialization. — Measured at 100,000 conversations / 1,000,000 messages in one end-to-end WebKit run (2026-09-13, [storage-stress.md](../validation/storage-stress.md)): startup 0.32 s, integrity on request 64.1 s, library paging 10 ms, a concurrent tab 91 ms, a 3,980 MB portable export in 62,678 bounded steps streamed to disk, and its restore validated in 71,596 bounded steps (95 minutes) into an isolated candidate of 2,300,000 records that was released, never activated — that run's export and restore predate the per-step transaction fixes; the ninth run (2026-09-14, [attempt 9](../validation/results/stress-browser-webkit-1m-attempt9.json)) measures both fixes in one bundle: export 3,980 MB in 4,846 s (was 9,832 s) over 62,679 steps, restore validated in 5,842 s over 71,596 steps, measured at 30,000 messages in [archive-scale.md](../validation/archive-scale.md); seven attempts found and fixed six scale defects on the way (unbounded integrity and snapshot steps, an unindexed library view, the harness's dropped deadline, an unbounded candidate import, and a per-node graph walk). Attachments at 10–50 GB, quota failure at that size, interrupted writes and migration stay at the storage proof's small scale. The stress harness ([storage-stress.md](../validation/storage-stress.md)) seeds through the production worker and measures integrity, library paging, cold reopen, a concurrent tab, a portable export streamed to disk in bounded steps and a restore validation streamed back; the smoke run passes in both engines and the 100k-conversation / 1M-message WebKit run is recorded there. Its first attempt found and fixed a real scale defect: the whole-file `integrity_check` outlived the client's 60 s reply deadline, and the same scan ran at startup; the explicit report now carries a 600 s deadline and the startup read is bounded by file size (ADR 0040 amendment 3). Its second attempt found the library view costing 25 s per page at 100k conversations; schema 13 materializes per-thread activity (ADR 0043). Its third attempt passed paging (9 ms first page) and found the export snapshot copying 4.7 GB in one step; the snapshot is now stepped by `maxBytes` (ADR 0010 amendment). Attachments at 10–50 GB exceed this machine's browser quota; quota failure, interrupted writes and migration stay at the storage proof's small scale.
- [x] Run PDF cases from 1 to 1000+ pages, including malformed, encrypted, multi-column, scanned, and image-heavy inputs; report memory, extraction speed, time to FTS, cancellation, and resume. — [pdf-scale.md](../validation/pdf-scale.md) maps every case to plan 14's retained browser evidence and the production performance harness: 1/100/1,000 pages measured end to end in both engines, 1,001 pages refused by the declared 1,000-page limit, malformed/encrypted/scanned as typed outcomes, multi-column through the layout proof, the 31 MB image-heavy PDF, Chromium per-isolate forced-GC memory, first-page FTS times, cancellation and resume. WebKit heap and native memory remain unobserved; OCR is deferred.
- [ ] Gate a semantic-enabled release on plans 16–22, including WebGPU and WASM routes, retrieval quality, 100k/500k/1M-vector behavior, indexing preemption, and optional-semantics failure scenarios.
- [ ] Validate web hosting and Docker headers/origin behavior, desktop installation and native integrations, release artifact integrity, signing/update configuration, and upgrade persistence. Keep unsupported WebViews explicitly provisional. — Web hosting/Docker is done ([web-hosting.md](../validation/web-hosting.md), 2026-09-13): the built image's isolation headers on every asset, WASM media types, SPA fallback versus asset 404s, the callback route's policy and log exclusion, and cross-origin isolation plus the storage backend in both engines; it found and fixed a missing-model 200 fallback and onboarding's unverified "model provided" claim. Release artifact integrity and signing/update state are recorded ([desktop-bundle.md](../validation/desktop-bundle.md), 2026-09-13): the produced app and disk image are hashed, the image checksum verifies, the bundle is now ad-hoc signed and sealed (it was only linker-signed, failing deep verification), no Developer ID exists on this machine and no updater is configured. Desktop installation on a clean machine, native integrations of the release bundle and upgrade persistence remain.
- [x] Publish host support, measured limits, known issues, migration/rollback instructions, and release checklists. Keep optional Cloud and explicit v1 non-goals out of local release blockers. — [docs/release.md](../release.md) (2026-09-13) publishes the host matrix, measured limits with their evidence, known issues, migration and rollback through portable export/restore, and the command checklist; Cloud and OCR are named as deferred, not blockers. The measured limits are updated as the 1M-message run completes.

## Deliverables and interfaces

- Milestone-specific release checklists, cross-host end-to-end results, stress reports, and supported-platform matrix.
- Reproducible release packaging/update configuration and documented recovery/rollback paths.

## Acceptance criteria

- [ ] Every claimed milestone has evidence for its required functionality, with no placeholder success indicators.
- [x] Disabling or breaking semantic inference leaves every product-core success criterion passing. — the §116 map in [traceability.md](../validation/traceability.md#product-116-product-core-criteria-with-semantic-indexing-disabled) names the evidence per requirement (imports, chat, FTS, provider switching, exports without an embedding runtime or before enrolment), the semantic namespace fault fixture proves exact search survives a damaged semantic index ([diagnostics.md](../validation/diagnostics.md)), and the [v1 gate](../validation/v1-gate.md) (2026-09-14) reran every family on the current tree in both engines with no enrolment.
- [ ] Platform support is based on actual OPFS/storage behavior, including Safari and Linux/WebKitGTK results where claimed.
- [x] A release archive can be exported, restored, and upgraded on the supported host matrix; unknown limits are disclosed rather than implied as tested. — portable and open exports with isolated restore validation and corrupted-container refusal pass in both engines ([archive-scale.md](../validation/archive-scale.md)); the cross-host matrix runs in both directions, web → desktop and desktop → web, with every collection digest, record and sync count and blob hash identical ([cross-host-restore.md](../validation/cross-host-restore.md), 2026-09-14); a 1,000,000-message export and its restore are recorded ([storage-stress.md](../validation/storage-stress.md)); archives from schema 8 upgrade through the migration-aware candidate with named refusals ([ADR 0016](../decisions/0016-startup-failure-and-schema-recovery.md)); Safari, Windows and Linux are unverified and the release page's host matrix discloses them as such rather than implying coverage ([release.md](../release.md)).

## Boundaries and sequencing

The listed dependency establishes the platform-validation foundation. Feature and recovery prerequisites are conditional on the milestone being validated, as listed in the tasks and roadmap README. Quixi Doctor is required for the complete local product gate, not the first usable build. This plan is revisited at each release gate instead of forcing all tracks into one serial launch.

[Back to the roadmap](./README.md)
