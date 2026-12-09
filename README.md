<img src="assets/icon.svg" width="64" height="64" alt="">

# TubeContext

Created in [T3 Code](https://t3.codes).

Chrome extension that turns a YouTube video into a zip: the full transcript as Markdown, with screenshots of the slides and diagrams placed where they appear.

## Load it

- Open `chrome://extensions`
- Turn on Developer mode
- Click Load unpacked and pick the `extension/` folder

## Use it

- Open a YouTube watch page
- Click the TubeContext toolbar icon, or press Alt+Shift+T
- A panel in the bottom right shows progress and has a Cancel button
- The zip downloads when it is done

## What is in the zip

- `transcript.md`: transcript with chapters as headings and screenshots inline
- `manifest.json`: video details, transcript segments, frames, detector settings, warnings
- `frames/`: the screenshots as JPEG, named `001_00-00-20.jpg` (number, then time)

## When it takes a screenshot

The rule is fixed and uses no model, so the same video gives the same screenshots every time.

- It looks at one small preview every 2, 5 or 10 seconds, from YouTube's own scrub-bar images
- A picture that stays still gets a screenshot when it differs from every earlier screenshot by 3% or more
- The screenshot is taken just before the picture changes, so slide builds are complete
- A moving picture gets a screenshot only when it differs from everything so far by 10% (slides) or 30% (live action), at most one per 30 seconds
- A region that keeps moving, like a speaker box next to slides, is ignored
- Blank frames are skipped
- Screenshots are grabbed at up to 1080p from the real video

## Limits

- Live streams, members-only and age-restricted videos are not supported
- The transcript is YouTube's default language
- Videos without scrub-bar previews are scanned by seeking, which is slower and needs the tab to stay visible
- The player is paused and switched to 1080p while it runs, then restored
- Screenshots are accurate to one preview interval

## Develop

- `npm install`
- `npm test`: unit tests, including golden detector fixtures
- `npm run check`: type check
- `npm run e2e`: runs the extension in Chromium against live YouTube, output in `tests/e2e/out/`
- `npm run icons`: renders `assets/icon.svg` to the PNG sizes in `extension/icons/`
- `node tools/calibrate.mjs <videoId>`: runs the detector on a video's previews and writes a contact sheet
