---
name: verify
description: Verify TubeContext end to end. Runs unit tests, the type check and the live YouTube run, then looks at the produced transcript and frames.
---

# Verify TubeContext

1. `npm test` must pass, including the five golden detector fixtures.
2. `npm run check` must pass.
3. `npm run e2e` must pass all three runs. It needs network access to YouTube and writes to `tests/e2e/out/<videoId>-<run>/`.
4. Open `tests/e2e/out/zjkBMFhNj_g-1/*/transcript.md`. Check that chapters are headings, that each screenshot sits next to the text it belongs to, and that the first paragraphs read cleanly.
5. Read two frames from `tests/e2e/out/zjkBMFhNj_g-1/*/frames/`. They must be sharp 1920 px slides with no player controls, ads or black frames.
6. Report anything odd you saw, even when the commands passed.
