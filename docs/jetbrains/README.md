# JetBrains tooling used in SkyRun

This is a factual record of which JetBrains tool touched this project and how.

## WebStorm 2026.3.2 (build WS-263.9005.87), headless

The code was written in a Linux build environment without a desktop, so WebStorm ran **headless** through its own command-line entry points. These run the same engines as the IDE's *Code > Inspect Code* and *Code > Reformat Code*:

| WebStorm entry point | What it did here |
|---|---|
| `bin/inspect.sh` | Ran WebStorm's inspections over the whole project with the shared profile in `.idea/inspectionProfiles/SkyRun.xml` (plus the IDE defaults). Results go to `docs/jetbrains/raw/` as XML. |
| `bin/format.sh` | Reformatted all JS, CSS and HTML with the project code style in `.idea/codeStyles/Project.xml` (2-space indent, double quotes, forced semicolons, 140 columns). |

One command runs both: `WEBSTORM_HOME=/path/to/WebStorm tools/jetbrains-check.sh --format`

The `.idea/` folder is committed so anyone opening the repo in WebStorm (or IntelliJ IDEA) gets the same inspection profile, code style and run configurations ("Unit tests", "Serve locally").

### What the inspections caught, and what changed

First full pass, before any fixes (counts are distinct problems):

| Inspection | Problems | Fix |
|---|---|---|
| JSJQueryEfficiency | 11 | The DOM helper was named `$`, so WebStorm treated it as jQuery and flagged repeated selectors. Renamed to `byId`. |
| JSCheckFunctionSignatures | 13 | Optional option-object parameters (`{ day }`, sound `tone()` options) were not typed. Added JSDoc types to `topScores`, `qualifies`, `dayKey` and `tone`. Number formatting made explicit. |
| JSUnresolvedReference | 11 | Node globals in `tools/` (now imported from `node:process`), API response fields (JSDoc return type on the Cloudflare helper), and the non-standard `performance.memory` (wrapped in a typed helper used only by soak mode). |
| JSUnusedGlobalSymbols | 4 | Removed an unused `announce()` export from `store.js`. The Worker's default export and the test hook `window.__skyrun` are used from outside the code base, so they are marked with `noinspection` comments. |
| JSIgnoredPromiseFromCall | 1 | `requestWakeLock()` promise is now explicitly `void`. |
| CssNoGenericFontName | 2 | Added a `sans-serif` fallback after the font variable. |
| CssReplaceWithShorthandSafely | 2 | Merged `background` + `background-attachment` in `board.css`. |
| Grazie / GrazieStyle (comments) | 3 | Reworded a comment and switched "centre" to "center". |

A later pass flagged a number assigned to `textContent` in the countdown; fixed with a template string.

Final pass (files in `raw/`): 16 remaining, all reviewed:

- **JSCheckFunctionSignatures (3), JSUnresolvedReference (2), NpmUsedModulesInstalled (1)**: all in `tools/` (Node scripts). The repo has no dependencies, so Node and Playwright type definitions aren't installed and WebStorm can't see `Buffer.toString(encoding)`, `server.listen()` or the optional `playwright` import used by the smoke test.
- **MarkdownUnresolvedFileReference (9)**: README links to the screenshots and to this file. The files exist; the headless run did not index the image files.
- **GrazieStyle (1)**: use "©" in the README copyright line. Applied after this pass.

## Not used

Rider, Junie and JetBrains Air were **not** used for this build: each needs a JetBrains account sign-in that wasn't available in the build environment. Nothing in this repo claims otherwise.
