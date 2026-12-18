# AXIOM: cinematic frontend transformation

Report for the owner of the repository. Branch `feature/cinematic-frontend`, baseline `75c72f0711355afea144a1b4bdbbe922347b9b23`.
Nothing is committed, pushed, merged or published. All changes are in the working tree and wait for your approval.

## Summary

- The interface has a new design on every screen: the entry page, the application shell and all 11 modules.
- Backend, firmware, simulator, scripts and the existing tests are unchanged. The only files outside `frontend/` are this report and the screenshots in `docs/screenshots/`.
- All tests that can run on this computer pass: 52 Python, 9 unit and 19 browser tests. The 12 browser tests that existed before pass without any change to them.
- Two things could not be checked here: the Arduino sketch builds (no `arduino-cli` on this computer) and the real servo (no board connected).
- One defect was there before this work and needs your decision: `uv.lock` does not match `pyproject.toml`, so `scripts/setup.ps1` fails on a fresh computer. See [Limitations](#limitations).

## The design

**Idea.** AXIOM is a Gothic waterworks at night. The valve handwheel and the rose window of the hall have the same shape, and that shape is also the AXIOM mark, the loading sign and the handwheel in the digital twin.

**Entry page.** Scrolling moves the camera through the hall, past the valve and up to the window, while four short chapters explain the platform. The login form stays beside the story on wide screens and is on the first screen on a phone. Scrolling is the browser's own. Nothing about modules or system state is shown before login.

**Picture sources.** The hall was modelled and rendered for AXIOM with Blender ([frontend/art/hall.py](frontend/art/hall.py)) and is stored in `frontend/public/hall/`. There are no stock images, and the interface loads nothing from the internet.

### Design system

All values are in [frontend/src/index.css](frontend/src/index.css).

| Colour | Value | Use |
|---|---|---|
| Smoke Black | `#14100e` | page |
| Wax Brown | `#5a3a2a` | structure, copper parts |
| Candle Gold | `#c49a4a` | primary action, selection |
| Warm Bone | `#e8d9bf` | text |
| Ember Red | `#8a2f22` | emergency lockdown, critical state |

Derived colours keep text readable on Smoke Black: secondary text 7.5:1, good 8.3:1, warning 8.2:1, danger 7.4:1, control borders 3.0:1. One muted blue-green was added and is used only for water, because water in gold or brown would be misread. The two chart colours were checked for colour-vision deficiency, and every bar also has a written number.

| Typeface | Use |
|---|---|
| Grenze Gotisch | the AXIOM wordmark |
| Grenze | headings |
| Barlow, Barlow Condensed | text and large figures (already in the project) |
| IBM Plex Mono | only what really travels on the cable (already in the project) |

Shared parts are in [frontend/src/components/ui.tsx](frontend/src/components/ui.tsx): panels, buttons, notes, tags, dialogs, loading and number animation.

### Motion

| Where | What moves | Why |
|---|---|---|
| Entry page | 49 pictures follow the scroll position | the story |
| After login | a short passage through the window, which never blocks a click | change of place |
| Valve and twin | pointer, disc and water follow the acknowledged angle | the actual state |
| Command center | a light runs down the command path when the device carried out a command | cause and effect |
| Twin and range | the camera travels between views | orientation |
| Guided demonstration | a progress bar with 12 parts | where you are |

With "reduce motion" switched on, the entry page shows five still pictures, cameras jump instead of travelling, and no animation repeats.

### Modules

| Module | What is new |
|---|---|
| Command center | command path as a pipe with gates, brass valve instrument, figures of the last hour |
| Valve control | the same instrument with a quarter-turn scale; a dashed mark shows the angle you are choosing before it is sent |
| Digital twin | new 3D valve with a handwheel, flanges, glass pipe and a vaulted hall |
| Industrial Cyber Range | large stage with caption; play, pause, next, reset and progress are always visible in the demonstration |
| Hardware view | wide bench drawing; a line connects the chosen part with its name |
| Attack simulation | list of attacks, one clear verdict, the layer that stopped the attack |
| Threat detection | threat level as rising steps, alerts before rules |
| Analytics | fewer frames, written totals, tooltips |
| Audit log | integrity check first, coloured edge and text for severity |
| Users | one row per account |
| Connection | simulation and live hardware as two separate plates; the one in use is named |

The shell has a grouped navigation that can be narrowed, a bar at the bottom of the screen on phones and tablets, a module search (Ctrl+K) that lists only what the role may open, and a counter for open alerts. Mode, device, security version, threat level and the emergency lockdown stay in view while scrolling. The lockdown still needs one press and no confirmation.

## Test results

| Check | Before | After |
|---|---|---|
| Type check (`tsc --noEmit`) | passed | passed |
| Production build | passed | passed |
| Unit tests (`npm test`) | 8 passed | 9 passed (1 new) |
| Browser tests in simulation (`npm run e2e`) | 12 passed | 19 passed (the same 12, 7 new) |
| Python tests: backend, simulator, firmware on the computer (`pytest`) | 52 passed | 52 passed |
| Arduino sketch builds (`scripts/firmware.ps1`) | not run | not run, no `arduino-cli` installed |

One of the last two full browser runs did not pass: the existing guided demonstration test went past its 180 second limit, although the failure picture shows the demonstration had reached its end. The next full run, on the same code, passed with that test at 24.8 s, its usual time. The cause of the slow run was not found.

The new browser tests are in [frontend/e2e/interface.spec.ts](frontend/e2e/interface.spec.ts). They check that:

- the login form is on the first screen at all five sizes, and scrolling is normal
- a guest sees and finds only the 7 modules a guest may open
- the search works with the keyboard alone
- the narrow navigation keeps its names and stays narrow after a reload
- the demonstration shows its progress and can be paused, moved on and reset
- no module is wider than the window at any of the five sizes, and the emergency lockdown is always in view
- no animation repeats on the entry page when "reduce motion" is on

### Screens checked

Every module and the entry page were opened in Chrome with the real backend and a temporary database at 1920×1080, 1440×900, 1280×720, 768×1024 and 390×844, and the screenshots were reviewed. Wide tables (audit log, comparison of versions) scroll inside their own area on a phone, as before.

Problems found and corrected in that review: the blackletter X in the wordmark was not readable, the users page was 96 px too wide at 1280, the last column of the audit table was cut off at 1280, the lockdown notice covered the labels of the facility, the entry picture was too dark on phones, the navigation did not fit a 720 px high screen, and the hall showed a double image when scrolling stopped between two pictures.

Screenshots are in [docs/screenshots/](docs/screenshots/): `entry`, `modules` (1440 px), `phone` (390 px), `other-sizes` and `states` (open valve, attacks, lockdown). Most show an active lockdown, because the test data triggers the detection rules. In long pictures, the navigation or status bar can appear in the middle or end early. That comes from photographing the whole page at once; in use, both stay in place.

### Performance

Measured at 1440×900 in Chrome on integrated graphics (Intel Iris Xe) with a 90 Hz screen. "Slowed" means that Chrome ran the page with a processor four times slower.

| Page | Before | After | Before, slowed | After, slowed |
|---|---|---|---|---|
| Entry page while scrolling | 90 fps | 85 to 90 fps | 90 fps | 55 to 86 fps |
| Command center | 89 to 90 fps | 88 to 90 fps | 88 to 90 fps | 86 to 90 fps |
| Digital twin | no valid value | 90 fps | no valid value | 70 to 73 fps |
| Industrial Cyber Range | 90 fps | 90 fps | 33 fps | 23 to 38 fps |

The ranges come from several runs. Some runs were discarded: Chrome drew only one picture per second, in the old and the new version alike, while an empty page later ran normally. This probably came from the screen being off or covered. One run of the command center (13 fps) was not confirmed by six repetitions.

- The login form is ready in about 0.3 s from the local server. The entry page loads 3.4 MB in total instead of 0.6 MB. The 49 hall pictures are 2.6 MB of that and load in the background while the form can already be used.
- The main script grew from 151 to 172 kB (compressed). The 3D and chart libraries still load only when their module is opened.
- The hall is drawn only when the scroll position or window size changes.

## Preservation report

| Protected part | Result | How it was checked |
|---|---|---|
| Backend, firmware, simulator, scripts, Python tests | unchanged | `git diff 75c72f0 -- . ':!frontend'` is empty |
| Frontend logic: API client, live connection, store, types, water process, indicators | unchanged | no difference in the existing files of `frontend/src/lib/` |
| Existing tests | unchanged | no difference in `demo.spec.ts`, `plant.test.ts`, `indicators.test.ts` or the test configuration |
| API requests | the same requests, each used equally often | all calls were extracted from both versions and compared |
| Permissions | the same roles for each of the 11 modules | comparison of the page list; the backend still decides |
| Attack scenarios | no new or changed attack | same calls; steps, texts and timing of the demonstration are unchanged |
| Valve limits, blocking reasons, lockdown and recovery | unchanged | same conditions in the code; covered by the existing browser tests |
| Honest readings | unchanged and stated more clearly | "Acknowledged (virtual device)", "Simulated, not measured" and "not available" remain in place |

### Modified files

Configuration and assets
- `frontend/package.json`, `frontend/package-lock.json`: two font packages
- `frontend/public/icon.svg`: new mark

Application
- `frontend/src/main.tsx`: font imports
- `frontend/src/index.css`: design system
- `frontend/src/App.tsx`: shell, navigation, search, transition after login

Components in `frontend/src/components/`
- `ui.tsx`, `valve.tsx`, `chain.tsx`, `comparison.tsx`, `events.tsx`: new design
- `board.tsx`: colours, line to the chosen part
- `cutaways.tsx`: colours
- `facility.tsx`: colours, light, label positions, camera distance of the overview

Pages in `frontend/src/pages/`
- `Analytics.tsx`, `Attacks.tsx`, `Audit.tsx`, `CommandCenter.tsx`, `Hardware.tsx`, `Range.tsx`, `System.tsx`, `Threats.tsx`, `Twin.tsx`, `Users.tsx`, `Valve.tsx`

### New files

- `frontend/src/pages/Entry.tsx`: entry page (the login form moved here from `App.tsx`)
- `frontend/src/components/hall.tsx`: the hall that follows the scroll position
- `frontend/src/lib/search.ts`, `search.test.ts`: module search and its test
- `frontend/e2e/interface.spec.ts`: browser tests for the new parts
- `frontend/public/hall/00.webp` to `48.webp`: the rendered pictures
- `frontend/art/hall.py`: the Blender script that drew them; not needed to build or run AXIOM
- `docs/screenshots/`, `FRONTEND_CINEMATIC_TRANSFORMATION_REPORT.md`

### Added dependencies

`@fontsource/grenze` and `@fontsource/grenze-gotisch` (both under the SIL Open Font License). They are fonts only, contain no code that runs, and are served by AXIOM itself like the fonts already in the project. Scrolling, 3D and animation use libraries that were already installed.

## Limitations

1. **`uv.lock` is out of date (existed before).** It still names the package `cyberguard`, while `pyproject.toml` says `axiom`, so `uv sync --locked` and `scripts/setup.ps1` fail. I did not change it, because it is outside the frontend. Running `uv lock` should correct it. For the tests here, the locked versions were installed from a corrected copy outside the repository.
2. **Arduino sketch builds not run.** `scripts/firmware.ps1` needs `arduino-cli` or the Arduino IDE, which are not installed. The firmware tests that run on the computer passed. The firmware itself is unchanged.
3. **Real hardware not tested.** No board was connected. The live-hardware texts and states use the same conditions as before, but were not seen with a real servo.
4. **Chrome only.** The browser tests use the installed Chrome. Firefox and Safari were not tested.
5. **3D needs WebGL**, as before. Without it, the twin and the range show the existing notice instead of the picture.
6. **Library warning.** The browser console shows `THREE.Clock: This module has been deprecated`. It comes from the 3D library and has no effect today.

## Decision for the owner

Approve or reject the changes for commit. To see them, run `npm ci` and `npm run build` in `frontend/`, then start AXIOM as usual.
