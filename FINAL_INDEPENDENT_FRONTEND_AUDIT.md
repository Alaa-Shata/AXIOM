# Final independent frontend audit

**Verdict: INCONCLUSIVE — EVIDENCE UNAVAILABLE**

## Targeted evidence completion (18 December 2026)

Preserved the earlier TypeScript, build, unit, Python and source-preservation results without rerunning them. At the beginning of this pass, port 8017 had no reported listener. A new Playwright invocation with `TEMP` and `TMP` set to `D:\Temp` reached all 19 numbered tests, including the guided demonstration and five-size responsive checks. It again remained running after test 19 without a final summary or exit status. A simultaneous repeat attempt failed with Windows socket error 10048 because the first audit run still owned its server. After interrupting **only that audit command**, a fresh run of the original 12-test `demo.spec.ts` sequence reached all 12 numbered tests, including the guided demonstration, but likewise remained running after the final test and required interruption. Neither invocation produced exit code 0. The exact reason for the Playwright shutdown hang remains undiagnosed; there is no evidence that a particular application assertion failed. These audit-created sessions were interrupted, and no pre-existing process was terminated.

The guided demonstration therefore has two additional executions reaching the next test, following the original sequence and using fresh simulation databases. A standalone `-g` invocation is inappropriate because this test depends on prior test state; no reliability claim from a successful repeated full test run is available.

The existing browser tests checked the login at 1920x1080, 1440x900, 1280x720, 768x1024 and 390x844, plus all eleven module widths and visibility of emergency lockdown at those sizes; their numbered tests reached completion twice across the two passes. Existing screenshots include entry captures at all five widths and module captures at 1920, 1440, 1280, 768 and 390. Independent visual inspection of those images and of the audit table at 1280 was not completed; presence of files alone is not a visual pass.

The 49 hall images total 2,609,342 bytes on disk, consistent with the previously reported increase from approximately 0.6 MB to 3.4 MB. This verifies asset size only. Browser network timings, time to usable login, throttled loading and frame performance were not measured independently, so a material performance regression cannot be ruled in or out.

**Outstanding blockers:** confirmed Playwright exit code 0; repeatability assessment with completed original-sequence runs; independent five-size visual and 1280 px audit-table review; measured login-load impact. The previous verdict remains **INCONCLUSIVE — EVIDENCE UNAVAILABLE**. No application source, tests or physical hardware were changed or operated.

## Candidate identity and scope

Inspected branch `feature/cinematic-frontend`, HEAD `75c72f0711355afea144a1b4bdbbe922347b9b23` (the original baseline). Candidate exists entirely as uncommitted changes: 25 tracked frontend files modified, no staged changes, and untracked transformation report, screenshots, artwork, hall images, new components, entry page and interface tests. Read the transformation report and inspected Git status, diff statistics, representative application diff, package configuration and test configuration. No tracked changes appeared under backend, firmware, simulator or scripts. Existing frontend library files and original browser tests do not appear in the changed-file list. This establishes file preservation, not complete behavioral equivalence of all eleven modules or security controls.

## Independently executed checks

| Check | Result |
|---|---|
| TypeScript (`tsc --noEmit`) and production Vite build | Passed, 3307 modules transformed; build warns that one chunk exceeds 900 kB. |
| Frontend unit tests | 9 passed across 3 files. |
| Python tests with repository `.venv` | 52 passed in 40.82 s; one dependency deprecation warning. |
| Browser suite with simulation database | All 19 tests reported `ok`, including original role, valve, lockdown, recovery, attacks, guided demonstration, phone layout and seven new interface tests. The Playwright command did not exit cleanly after reporting the tests; the server retained port 8017. Consequently no successful process-level 19/19 completion can be claimed. |
| Guided demonstration reliability | One successful execution in the suite (24.2 s). Three-repeat attempt could not start because port 8017 remained occupied. Intermittent timeout is unresolved. |

The first browser attempt could not start the simulation backend: Windows returned `WinError 650` while renaming a temporary audit file under the sandbox's default TEMP. Setting `TEMP` and `TMP` to `D:\Temp` allowed the 19 tests to execute. No physical device was operated.

## Preservation and visual evidence

The eleven route entries and their roles in the inspected `App.tsx` diff match the baseline: seven guest routes, two additional staff routes, and two admin routes. Backend authorization remains in its unchanged files. The original browser tests exercised role restrictions, valve readings, attack results, lockdown and administrator recovery successfully. Full line-by-line review of every modified UI component, direct inspection of screenshots at all five sizes, and independent visual confirmation of the corrected 1280 px audit table were not completed. The new browser suite reported success for its five-size login and responsive checks; this is automated coverage rather than independent screenshot review.

The report attributes the 0.6 MB to 3.4 MB entry transfer increase mostly to 49 hall images and claims the login form is usable before background image loading. The independent build shows the main JS at 171.59 kB gzip and a separate 248.61 kB gzip plant chunk. No independent network timing, throttled load or frame measurement was completed, so the materiality of the performance change remains unverified.

The committed `uv.lock` contains `name = "cyberguard"`, while the committed `pyproject.toml` names `axiom`; neither is in the working-tree changes, so that mismatch predates this redesign. `uv sync --locked` was not independently executed. Firmware compilation and real hardware were not tested.

## Findings and decision

- **Blocking evidence gap:** the full browser command did not return a final exit status, and the guided demonstration could not be repeated because its server retained port 8017.
- **Blocking evidence gap:** independent visual checks of all screen sizes and the 1280 px audit table, and an independent entry-load performance measurement, remain outstanding.
- **Pre-existing setup issue:** committed lockfile package name differs from committed project name; actual setup failure was not independently reproduced.
- **Non-blocking build notice:** Vite reports one chunk above 900 kB.

The checks that completed support substantial frontend functionality and preserved tracked backend code. They do not establish all requested acceptance criteria. Resolve the browser process/port issue and complete the targeted visual and performance checks before an owner acceptance verdict.
