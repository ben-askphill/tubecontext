# TubeContext build plan

Chrome extension (MV3, load unpacked) that turns a YouTube video into a zip: the full transcript as Markdown with screenshots of the slides and diagrams placed where they appear, plus the screenshot files and a JSON manifest.

## What you get

One click on the toolbar icon (or Alt+Shift+T) on a YouTube watch page downloads `<title-slug>-<videoId>.zip`:

```
<title-slug>-<videoId>/
  transcript.md      full transcript, YouTube chapters as headings, frames inline
  manifest.json      video, transcript segments, frames, detector params, warnings
  frames/001_00-00-20.jpg ...
```

## How it decides when to screenshot

Fixed rule, integer math, no model. Same video and same extension version give the same screenshots every run.

- Sample: one thumbnail every 2, 5 or 10 seconds, taken from YouTube's own storyboard sprites (the scrub-bar previews). No playback needed. A one hour video is about 40 small image requests.
- Signature: each thumbnail becomes a 64 x 36 grid of brightness values.
- Difference between two samples: the share of grid cells whose brightness moved by 24 or more (of 255).
- Motion mask: cells that change in 20% or more of consecutive pairs are a "live" region (a speaker box next to slides) and are ignored. If more than 40% of the picture is live, the video is live action or animation and nothing is masked.
- Static picture (changed less than 2% since the previous sample): take a screenshot when it differs 3% or more from every screenshot already taken. It is taken at the last sample before the picture changes, so slide builds are complete, and it is placed in the transcript where the picture first appeared.
- Moving picture: take a screenshot only when it differs from everything taken so far by 10% (slide-style video) or 30% (live action), at most one per 30 seconds.
- Blank frames (fades to black) are skipped.
- Full resolution: the player is switched to 1080p, the video is seeked to each chosen moment, and the real frame is grabbed. Each grab is compared with the thumbnail that selected it and the result is recorded in the manifest.

Calibrated on real storyboards (2026-12-09):

| Video type | Length | Screenshots | Per minute |
|---|---|---|---|
| Slides with small speaker box (Karpathy, Intro to LLMs) | 60 min | 57 | 0.95 |
| Conference talk, speaker pane beside slides (GOTO, Godbolt) | 43 min | 39 | 0.90 |
| Conference talk, drawing on a tablet (GOTO, Kent Beck) | 57 min | 42 | 0.73 |
| Screencast, coding (Karpathy, build GPT) | 116 min | 110 | 0.95 |
| Whiteboard (Khan Academy) | 12 min | 6 | 0.52 |
| Animation (3Blue1Brown) | 19 min | 17 | 0.91 |
| TED talk, camera cuts and slide inserts | 14 min | 15 | 1.07 |
| Music video (worst case, constant cuts) | 4 min | 7 | 1.97 |

## Facts checked against live YouTube

| Question | Result |
|---|---|
| Caption track URL (`/api/timedtext`) | Returns 200 with an empty body without a player token. Not usable |
| `youtubei/v1/get_transcript` | 400 FAILED_PRECONDITION. Not usable |
| `youtubei/v1/get_panel` with `panelId: "PAmodern_transcript_view"` | Works from the page with a minimal context and no cookies. Returns chapters and segments. Primary transcript source |
| Clicking "Show transcript" and reading the DOM | Works (`transcript-segment-view-model`). Fallback transcript source |
| Storyboard sprites on `i.ytimg.com` | WebP, `access-control-allow-origin: https://www.youtube.com`, so a content script can read the pixels. Best level is 320 x 180 |
| Storyboard interval | 2 s (4 min video), 5 s (12 to 14 min), 10 s (19 min and longer) |
| Videos without storyboards | Exist (the 19 second `jNQXAC9IVRw`). Needs a seek-sampling fallback |
| `video.currentTime = t`, then canvas `drawImage` | Works, about 0.1 s per seek, canvas is not tainted |
| `requestVideoFrameCallback` after a seek on a paused video | Fires only sometimes. Use `seeked` as the gate, rVFC as a bonus |
| `player.setPlaybackQualityRange('hd1080','hd1080')` | Switches 480p to 1080p in about 0.2 s |
| Headless Chromium on YouTube | Streams stall with the HeadlessChrome user agent. A normal user agent works |

## Architecture

The content script on the YouTube page owns the job. The service worker only injects it and runs three small functions in the page's own JavaScript world. No build step, plain ES modules, no runtime dependencies.

```
extension/
  manifest.json
  icons/icon-16.png, icon-32.png, icon-48.png, icon-128.png
  src/
    background.js        action click -> inject loader; "page-call" messages -> MAIN world
    page-fns.js          readVideo, setQuality (self-contained, run in MAIN world)
    core/                pure, no DOM, no chrome.*, tested in Node
      signature.js       lumaGrid, diffFraction
      detect.js          selectKeyframes, DETECTOR_PARAMS, DETECTOR_VERSION
      storyboard.js      parseStoryboardSpec, pickLevel, sheetCount, sheetUrl, thumbRect
      transcript.js      panelParams, parsePanel
      markdown.js        renderMarkdown
      zip.js             zipStore, crc32
      format.js          formatClock, fileStamp, slugify
    content/
      loader.js          classic script, dynamic-imports main.js once, calls toggle()
      main.js            job pipeline and state
      overlay.js         shadow DOM status panel
      sampler.js         storyboard sampling, seek sampling fallback
      capture.js         seek, grab frame, player state save and restore
      transcript-source.js  get_panel fetch, DOM fallback
tests/
  unit/*.test.js         node --test
  fixtures/              already in the repo, do not regenerate
  e2e/run.mjs            real Chromium + real YouTube
tools/calibrate.mjs      storyboards -> contact sheet, for tuning thresholds
.claude/skills/verify/SKILL.md
```

### manifest.json

- `manifest_version: 3`, `name: "TubeContext"`, `version: "0.1.0"`, `minimum_chrome_version: "120"`
- `permissions: ["scripting"]`, `host_permissions: ["https://www.youtube.com/*"]`
- `background: { "service_worker": "src/background.js", "type": "module" }`
- `action` with icons and `default_title`, no popup
- `commands._execute_action.suggested_key.default: "Alt+Shift+T"`
- `web_accessible_resources`: `src/content/*.js` and `src/core/*.js` for `https://www.youtube.com/*`

### Data shapes

```js
/** @typedef {{ok: true, videoId: string, title: string, author: string, lengthS: number,
 *   isLive: boolean, adShowing: boolean, storyboardSpec: string|null,
 *   clientVersion: string, hl: string, qualityLevels: string[]} |
 *   {ok: false, reason: string}} VideoInfo */

/** @typedef {{level: number, width: number, height: number, count: number, cols: number,
 *   rows: number, intervalMs: number, name: string, sigh: string, base: string}} StoryboardLevel */

/** @typedef {{signatures: Uint8Array[], intervalS: number, source: 'storyboard'|'seek'}} Samples */

/** @typedef {{index: number, fromIndex: number, kind: 'hold'|'motion'}} Keyframe */
/** @typedef {{keyframes: Keyframe[], liveFraction: number, masked: boolean}} Detection */

/** @typedef {{title: string, startS: number}} Chapter */
/** @typedef {{startS: number, text: string}} Segment */
/** @typedef {{source: 'panel-api'|'panel-dom', chapters: Chapter[], segments: Segment[]}} Transcript */

/** @typedef {{file: string, t: number, appearT: number, kind: 'hold'|'motion', sampleIndex: number,
 *   width: number, height: number, mediaTime: number|null, storyboardDiff: number|null}} Frame */

/** @typedef {{phase: 'reading'|'transcript'|'sampling'|'capturing'|'packaging', done: number, total: number} |
 *   {phase: 'done', fileName: string, frames: number, segments: number, warnings: string[]} |
 *   {phase: 'error', message: string} | {phase: 'cancelled'}} JobStatus */
```

### core/signature.js

- `GRID_W = 64`, `GRID_H = 36`
- `lumaGrid(rgba, stride, x0, y0, w, h)` returns `Uint8Array(2304)`. Cell `(gx, gy)` covers source columns `x0 + floor(gx*w/64)` up to `x0 + max(floor((gx+1)*w/64), floor(gx*w/64) + 1)` (same for rows), value is `floor(sum/n)` of `(77*R + 150*G + 29*B) >> 8`. `stride` is the source image width in pixels
- `diffFraction(a, b, tau)` is the share of cells with `|a[i] - b[i]| >= tau`
- Reference: `sig.mjs` in the prototype folder. Port it exactly, the golden fixtures depend on it

### core/detect.js

`selectKeyframes(signatures, intervalS, params = DETECTOR_PARAMS)` returns `Detection`. `DETECTOR_VERSION = 1`.

| Param | Value | Meaning |
|---|---|---|
| `tau` | 24 | brightness step that counts as a changed cell |
| `still` | 0.02 | below this vs the previous sample the picture is static |
| `fine` | 0.03 | novelty needed for a static picture |
| `transient` | 0.10 | novelty needed for a moving sample in a slide-style video |
| `coarse` | 0.30 | novelty needed for a moving sample in a live-action video |
| `liveFreq` | 0.20 | change frequency that marks a cell as live |
| `maxLive` | 0.40 | above this live share nothing is masked |
| `blank` | 0.005 | share of cells off the median below which a frame is blank |
| `motionGapS` | 30 | minimum seconds between two motion keyframes |
| `minPairs` | 30 | fewer consecutive pairs than this: no mask |

Algorithm, exactly (reference: `select` in `det2.mjs`, where `gap` is `motionGapS`):

1. `n` samples, `N` cells. `freq[c]` counts consecutive pairs where cell `c` changed by `tau` or more.
2. `live` is the list of cells with `freq[c] >= liveFreq * max(1, n-1)`, or empty when `n - 1 < minPairs`. `liveFraction = live.length / N`.
3. `presentation = live.length <= maxLive * N`. `masked = live.length > 0 && presentation`. `active` is every cell when not masked, else every cell not in `live`.
4. `D(i, j)` is the changed share over `active` cells only (divide by `active.length`). `d[0] = 1`, `d[i] = D(i, i-1)`.
5. `novel(i, thr)` is true when `D(i, k.index) >= thr` for every keyframe kept so far.
6. Walk `i` from 0 with `lastMotion = -1`:
   - If `(i > 0 && d[i] < still) || (i+1 < n && d[i+1] < still)`: hold. `j = i`; while `j+1 < n && d[j+1] < still && D(j+1, i) < fine`, `j++`. If sample `j` is not blank and `novel(j, fine)`, keep `{index: j, fromIndex: i, kind: 'hold'}`. Continue at `i = j + 1`.
   - Else: `thr = presentation ? transient : coarse`. If sample `i` is not blank, and `lastMotion < 0 || (i - lastMotion) * intervalS >= motionGapS`, and `novel(i, thr)`: keep `{index: i, fromIndex: i, kind: 'motion'}` and set `lastMotion = i`. Continue at `i + 1`.
7. Blank: with `med` the median cell value (first value where the cumulative histogram reaches half), a sample is blank when the share of cells with `|v - med| >= tau` is below `blank`. Uses all cells, not only active ones.
8. `n === 0` returns no keyframes.

### core/storyboard.js

- Spec format: `base|L0|L1|...`, each level `width#height#count#cols#rows#intervalMs#name#sigh`. Level index is the position after the base.
- `parseStoryboardSpec(spec)` returns `StoryboardLevel[]`, throws on a malformed spec.
- `pickLevel(levels)` returns the level with the largest `width * height` among those with `intervalMs > 0`, or `null`.
- `sheetCount(level) = ceil(count / (cols * rows))`.
- `sheetUrl(level, n) = base.replace('$L', level.level).replace('$N', name.replace('$M', n)) + '&sigh=' + sigh`.
- `thumbRect(level, k)` returns `{sheet, x, y, w, h}` with `sheet = floor(k / (cols*rows))`, position from `k % (cols*rows)`.
- Sample `k` is at time `k * intervalMs / 1000`.

### core/transcript.js

- `panelParams(videoId)`: base64 of bytes `[0xaa, 0x09, len+4, 0x0a, len, ...videoId ASCII, 0x18, 0x01]`. `panelParams('zjkBMFhNj_g') === 'qgkPCgt6amtCTUZoTmpfZxgB'`.
- `parsePanel(json)`: walk `content.engagementPanelSectionListRenderer.content.sectionListRenderer.contents[]`. Each `itemSectionRenderer` may have `header.macroMarkersPanelItemViewModel` with `item.timelineChapterViewModel.title` and `onTap.innertubeCommand.watchEndpoint.startTimeSeconds` (a chapter). Each entry of `itemSectionRenderer.contents[]` has `macroMarkersPanelItemViewModel` with `onTap.innertubeCommand.watchEndpoint.startTimeSeconds` and `item.timelineItemViewModel.contentItems[].transcriptSegmentViewModel.simpleText` (join several content items with a space). Missing `startTimeSeconds` means 0. Skip entries without text. Throw `Error('No transcript segments in panel response')` when none are found.
- Returns `{chapters, segments}` sorted by `startS`, text whitespace-collapsed.

### core/markdown.js

`renderMarkdown({video, capturedAt, transcript, frames, detection})` returns a string.

- Header: `# {title}`, then a bullet list: Channel, URL (`https://www.youtube.com/watch?v={id}`), Duration, Frames (`{n}`), Captured (ISO date).
- Events in time order: chapter at `startS` (`## {title}`), frame at `appearT` (`![{clock}](frames/{file name})`), segment at `startS`. Same time: chapter, then frame, then segment.
- Paragraphs: consecutive segments joined by a space. A new paragraph starts after any chapter or frame, and when the current paragraph already spans 60 seconds or more. Each paragraph starts with `[{clock}](https://youtu.be/{id}?t={floor(startS)})` and a space.
- No transcript: one line `No transcript is available for this video.` and then every frame in order, each preceded by its clock time.
- Blank line between blocks, file ends with one newline.

### core/zip.js

- `crc32(bytes)`, table based. `crc32('123456789') === 0xCBF43926`.
- `zipStore(entries, date)` with `entries: {name: string, data: Uint8Array}[]` returns `Uint8Array`. Store only (method 0), UTF-8 names with flag bit 11, DOS time from `date`, local headers plus central directory plus end record. Throws above 65535 entries or 4 GiB. Must pass `unzip -t`.

### core/format.js

- `formatClock(s)`: `m:ss` under an hour, `h:mm:ss` from an hour (floor seconds).
- `fileStamp(s)`: `hh-mm-ss`.
- `slugify(title, max = 60)`: lowercase ASCII, non-alphanumerics to `-`, trimmed, `video` when empty.

### background.js and page-fns.js

- `chrome.action.onClicked`: if the tab URL is not `https://www.youtube.com/watch...`, set the action title to `Open a YouTube video, then click TubeContext` and badge `!` for that tab and stop. Otherwise clear the badge and `chrome.scripting.executeScript({target: {tabId}, files: ['src/content/loader.js']})`.
- `chrome.runtime.onMessage` for `{type: 'page-call', fn, args}` from a content script: look `fn` up in `PAGE_FNS` (a frozen object, reject unknown names), run it with `chrome.scripting.executeScript({target: {tabId: sender.tab.id}, world: 'MAIN', func, args})`, respond with `{ok: true, result}` or `{ok: false, error}`. Return `true` to keep the channel open.
- `readVideo()`: reads `document.querySelector('#movie_player')`, `getPlayerResponse()`, `videoDetails`, `storyboards.playerStoryboardSpecRenderer.spec`, `window.ytcfg.get('INNERTUBE_CLIENT_VERSION')`, `ytcfg.get('HL')`, `getAvailableQualityLevels()`, class `ad-showing`. Returns `{ok: false, reason}` when the player or response is missing, or when `videoDetails.videoId` differs from the `v` URL parameter (stale after in-page navigation).
- `setQuality(level)`: returns the previous `getPreferredQuality?.() ?? 'auto'`, then calls `setPlaybackQualityRange(level, level)`.
- Page functions are serialized, so they cannot reference anything outside their own body.

### content scripts

- `loader.js`: `globalThis.__tubecontext ??= import(chrome.runtime.getURL('src/content/main.js')); globalThis.__tubecontext.then(m => m.toggle());`
- `main.js` `toggle()`: no job running starts one; a running job does nothing; a finished overlay starts a new job.
- Job steps, each reported through one `setStatus(JobStatus)`, with one `AbortController` for Cancel:
  1. `readVideo` through `page-call`. Stop with a clear message when: not ok, live, ad showing, no `video.html5-main-video`, duration not finite.
  2. Transcript. `get_panel` first: `POST /youtubei/v1/get_panel?prettyPrint=false`, `credentials: 'omit'`, JSON body `{context: {client: {clientName: 'WEB', clientVersion, hl}}, panelId: 'PAmodern_transcript_view', params: panelParams(videoId)}`. On any failure use the DOM fallback: click `ytd-video-description-transcript-section-renderer button`, wait up to 10 s for `transcript-segment-view-model`, read `.ytwTranscriptSegmentViewModelTimestamp` (parse `h:mm:ss` or `m:ss`) and `span[role="text"]`, chapters from `timeline-chapter-view-model h3` in document order (a chapter starts at its first following segment), then close the panel with its `#visibility-button button`. Both failing is not fatal: transcript is `null` and a warning is recorded.
  3. Samples. Storyboard path: fetch every sheet (`credentials: 'omit'`, up to 4 in parallel), `createImageBitmap`, draw to a canvas at natural size, `getImageData`, `lumaGrid` per thumb using the real bitmap width as stride. Any failure, or no usable level, falls back to seek sampling: `intervalS` is 2 for videos up to 5 minutes, 5 up to 20 minutes, else 10; seek to each `k * intervalS`, draw the video scaled to 320 x 180, `lumaGrid`.
  4. `selectKeyframes`.
  5. Capture. Save `currentTime`, `paused`, then pause. Pick the first of `hd1080`, `hd720`, `large` that is in `qualityLevels`, call `setQuality`, wait up to 5 s for `videoHeight` to reach it. For each keyframe: `t = clamp(index * intervalS, 0, lengthS - 0.5)`; register `requestVideoFrameCallback` when available, set `currentTime`, await `seeked` (10 s timeout), then wait for the rVFC or 400 ms, then for `readyState >= 2` (5 s timeout); draw at natural size capped to 1920 wide; `toBlob('image/jpeg', 0.9)`. On the storyboard path compute the frame's own signature and `storyboardDiff = diffFraction(frameSig, sampleSig, tau)`; above 0.25 retry once at `t + 0.05` and keep the lower one. Abort the job with a clear message if the player gets class `ad-showing`. In `finally`: restore quality, `currentTime`, and play state.
  6. Package. `appearT` is 0 when `fromIndex === 0`, `(fromIndex - 0.5) * intervalS` for holds, `index * intervalS` for motion. File name `frames/{seq padded to 3}_{fileStamp(t)}.jpg`. Zip `transcript.md`, `manifest.json`, frames under the top folder, download through a temporary `<a download>` with a blob URL, revoke it after.
- `manifest.json` in the zip: `{tubecontext: version, capturedAt, video: {id, title, author, lengthS, url}, detector: {version, params, source, intervalS, sampleCount, liveFraction, masked}, transcript: Transcript|null, frames: Frame[], warnings: string[]}`.
- Zero keyframes is fine: the zip has the transcript only. No transcript and no frames is an error.
- `overlay.js`: one shadow-root panel fixed bottom right, 320 px wide. Product name, one status line (`aria-live="polite"`), a thin progress bar, one button (Cancel while running, Close after). Status text per phase: `Reading video`, `Fetching transcript`, `Scanning {done} of {total} previews`, `Capturing frame {done} of {total}`, `Building zip`, `Saved {fileName}` with `{frames} frames, {segments} transcript lines`, plus warnings. Style: `#141414` background, `#f2f2f2` text, `#a3a3a3` secondary, system font 13 px, 6 px radius. No pills, gradients, icons, uppercase labels, or monospace.

## Edge cases

| Case | Behaviour |
|---|---|
| Not a watch page | Badge `!` and a title hint, nothing injected |
| Ad playing | Error: wait for the ad to finish and click again |
| Live stream | Error: live streams are not supported |
| No captions | Frames only, `transcript.md` says so, warning in the overlay |
| No storyboard | Seek sampling, slower, tab should stay visible |
| No 1080p | Highest of 720p or 480p, actual size recorded per frame |
| In-page navigation to another video | `readVideo` detects the stale response and asks to retry |
| Clicked twice | Second click is ignored while a job runs |
| Cancel | Player state restored, no download |

## Tests and verification

- `npm test`: `node --test tests/unit`. Golden detector tests for the five fixtures in `tests/fixtures/detect` (`.sig.gz` is `count` signatures of 2304 bytes, `.json` has `intervalS` and the expected keyframes), synthetic detector cases (all identical, A then B, return to A, blank, motion gap, drift, determinism), storyboard spec parsing against `tests/fixtures/storyboard-spec.txt`, `parsePanel` against `tests/fixtures/panel-response.json` (3 chapters at 0, 20, 257 s; 68 segments), Markdown layout rules, zip checked with `unzip -t`, formatters.
- `npm run check`: `tsc --noEmit` over the extension with `// @ts-check`, JSDoc types and `@types/chrome`.
- `npm run e2e`: `tests/e2e/run.mjs` launches `/usr/bin/chromium` through `playwright-core` with the unpacked extension, a normal Chrome user agent, `--disable-blink-features=AutomationControlled`, `--mute-audio`, and the `SOCS=CAI` cookie. It opens a real video, triggers the action from the service worker (`chrome.action.onClicked.dispatch(tab)`), waits for the download, unzips it and asserts: `unzip -t` passes, `transcript.md` and `manifest.json` exist, segment and frame counts are above a floor, every frame is a JPEG at least 1280 wide, the median `storyboardDiff` is under 0.10, every frame file is referenced in `transcript.md`. Runs: `riXcZT2ICjA` (storyboard path), the same video again (identical keyframe list), `jNQXAC9IVRw` (seek-sampling path), `riXcZT2ICjA` with `get_panel` blocked by a route (DOM transcript fallback).
- `/verify` at the end: the repo gets `.claude/skills/verify/SKILL.md` that runs the three commands and then opens the produced `transcript.md` and two frames to look at them.

## Out of scope for this build

- Choosing a caption language (YouTube's default transcript is used)
- A settings page for the thresholds (they live in `DETECTOR_PARAMS`)
- Members-only and age-restricted videos
- Chrome Web Store packaging
- A finer second pass to find the exact second a slide changes (the capture moment is accurate to one sampling interval)

## Changes accepted during the build

Accepted by Claude (lead) on 2026-12-09 after the live runs passed.

- Capture seeks to the first keyframe before switching quality, then pauses again. A quality switch far from the playhead stalled the first seek for over 10 seconds
- The player is paused before sampling, not at the start of capture, because seek sampling needs it
- `Frame.file` holds the relative path `frames/NNN_hh-mm-ss.jpg`. Image alt text uses `appearT`
- `renderMarkdown` takes no `detection` argument. `detect.js` also exports `appearTime(keyframe, intervalS)`
- A paragraph breaks when a segment starts 60 seconds or more after the paragraph's first segment
- End-to-end runs are `zjkBMFhNj_g` (storyboard, API transcript, 1080p), `riXcZT2ICjA` twice (identical keyframes, second run on the DOM transcript fallback) and `jNQXAC9IVRw` (seek sampling)
- Live result for `zjkBMFhNj_g`: 56 frames, all 1920 x 1080, median thumbnail match 0.001. The golden fixture has 57 because it was decoded with ffmpeg, not Chrome; one borderline sample differs
