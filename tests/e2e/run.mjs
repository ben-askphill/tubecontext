// Real Chromium, real YouTube. Usage: node tests/e2e/run.mjs [videoId-run ...]
import { chromium } from 'playwright-core';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '../..');
const EXTENSION = path.join(ROOT, 'extension');
const OUT = path.join(ROOT, 'tests/e2e/out');
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const JOB_TIMEOUT_MS = 15 * 60_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};

async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tubecontext-e2e-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: '/usr/bin/chromium',
    headless: true,
    userAgent: USER_AGENT,
    viewport: { width: 1280, height: 800 },
    locale: 'en-US',
    acceptDownloads: true,
    args: [
      `--disable-extensions-except=${EXTENSION}`,
      `--load-extension=${EXTENSION}`,
      '--disable-blink-features=AutomationControlled',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  await context.addCookies([{ name: 'SOCS', value: 'CAI', domain: '.youtube.com', path: '/' }]);
  return { context, profile };
}

/** Runs the extension on one video and returns the unzipped result. */
async function exportVideo({ id, label, blockPanel }) {
  const outDir = path.join(OUT, label);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const { context, profile } = await launch();
  const log = [];
  try {
    if (blockPanel) {
      // The page's own get_panel request carries x-youtube-client-name, the extension's does not.
      await context.route('**/youtubei/v1/get_panel*', async (route) => {
        const headers = await route.request().allHeaders();
        return headers['x-youtube-client-name'] ? route.continue() : route.abort();
      });
    }
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const page = context.pages()[0] ?? (await context.newPage());
    page.on('console', (m) => log.push(`console.${m.type()}: ${m.text()}`));
    page.on('pageerror', (e) => log.push(`pageerror: ${e.message}`));
    await page.goto(`https://www.youtube.com/watch?v=${id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () =>
        document.querySelector('#movie_player')?.getPlayerResponse?.()?.videoDetails &&
        document.querySelector('video.html5-main-video')?.readyState >= 1,
      null,
      { timeout: 60_000 },
    );
    await sleep(3000);

    const download = page.waitForEvent('download', { timeout: JOB_TIMEOUT_MS });
    await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/watch*' });
      chrome.action.onClicked.dispatch(tab);
    });

    let finished = false;
    const failure = (async () => {
      while (!finished) {
        await sleep(1000);
        const state = await page.evaluate(() => {
          const host = document.getElementById('tubecontext-root');
          return { phase: host?.dataset.phase, text: host?.shadowRoot?.querySelector('.status')?.textContent };
        });
        if (state.phase === 'error' || state.phase === 'cancelled') throw new Error(`${state.phase}: ${state.text}`);
      }
      return null;
    })();
    const saved = await Promise.race([download, failure]).finally(() => {
      finished = true;
    });
    const zip = path.join(outDir, saved.suggestedFilename());
    await saved.saveAs(zip);
    await run('unzip', ['-q', zip, '-d', outDir]);
    const top = fs.readdirSync(outDir).find((f) => fs.statSync(path.join(outDir, f)).isDirectory());
    return { zip, dir: path.join(outDir, top) };
  } catch (e) {
    e.message += `\n${log.slice(-15).join('\n')}`;
    throw e;
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

async function inspect({ zip, dir }, { minWidth }) {
  const failures = [];
  const check = (ok, message) => ok || failures.push(message);
  const test = await run('unzip', ['-t', zip]).catch((e) => e);
  check(/No errors detected/.test(test.stdout ?? ''), 'unzip -t failed');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const markdown = fs.readFileSync(path.join(dir, 'transcript.md'), 'utf8');
  const { frames, transcript, detector } = manifest;
  for (const f of frames) check(markdown.includes(`](${f.file})`), `${f.file} is not referenced in transcript.md`);
  if (frames.length) {
    const { stdout } = await run('magick', [
      'identify', '-format', '%m %w\n', ...frames.map((f) => path.join(dir, f.file)),
    ]);
    const rows = stdout.trim().split('\n').map((l) => l.split(' '));
    check(rows.every(([format]) => format === 'JPEG'), 'a frame is not a JPEG');
    if (minWidth) check(rows.every(([, w]) => Number(w) >= minWidth), `a frame is narrower than ${minWidth}px`);
  }
  const diffs = frames.map((f) => f.storyboardDiff).filter((d) => d !== null);
  return { manifest, markdown, failures, check, frames, transcript, detector, diff: median(diffs) };
}

const key = (frames) => JSON.stringify(frames.map((f) => [f.t, f.kind, f.sampleIndex]));
const results = [];

async function scenario(label, id, options, assertions) {
  const started = Date.now();
  let summary;
  let failures;
  try {
    const out = await inspect(await exportVideo({ id, label, blockPanel: options.blockPanel }), options);
    assertions(out);
    results.push({ label, ...out });
    failures = out.failures;
    summary =
      `source=${out.detector.source} transcript=${out.transcript?.source ?? 'none'}/${out.transcript?.segments.length ?? 0} ` +
      `frames=${out.frames.length} medianDiff=${out.diff.toFixed(3)}`;
  } catch (e) {
    failures = [String(e.message ?? e)];
    summary = 'run failed';
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`${failures.length ? 'FAIL' : 'ok  '} ${label} ${summary} ${seconds}s`);
  for (const f of failures) console.log(`     ${f}`);
  return failures.length === 0;
}

const scenarios = [
  ['zjkBMFhNj_g-1', 'zjkBMFhNj_g', { minWidth: 1280 }, ({ check, transcript, frames, detector, diff, markdown }) => {
    check(detector.source === 'storyboard', `detector source is ${detector.source}`);
    check(transcript?.source === 'panel-api', `transcript source is ${transcript?.source}`);
    check(transcript?.segments.length > 400, `only ${transcript?.segments.length} segments`);
    check(frames.length >= 50 && frames.length <= 65, `${frames.length} frames, wanted 50 to 65`);
    check(diff < 0.1, `median storyboardDiff ${diff.toFixed(3)} is not under 0.10`);
    const headings = markdown.split('\n').filter((l) => l.startsWith('## '));
    check(transcript?.chapters.length > 0 && headings.length === transcript.chapters.length, 'chapters are not all headings');
  }],
  ['riXcZT2ICjA-1', 'riXcZT2ICjA', { minWidth: 1280 }, ({ check, transcript }) => {
    check(transcript?.source === 'panel-api', `transcript source is ${transcript?.source}`);
  }],
  ['riXcZT2ICjA-2', 'riXcZT2ICjA', { minWidth: 1280, blockPanel: true }, ({ check, transcript, frames }) => {
    check(transcript?.source === 'panel-dom', `transcript source is ${transcript?.source}`);
    check(transcript?.segments.length > 50, `only ${transcript?.segments.length} segments`);
    const first = results.find((r) => r.label === 'riXcZT2ICjA-1');
    check(first && key(first.frames) === key(frames), 'keyframes differ between the two runs');
  }],
  ['jNQXAC9IVRw-1', 'jNQXAC9IVRw', {}, ({ check, detector, frames }) => {
    check(detector.source === 'seek', `detector source is ${detector.source}`);
    check(frames.length >= 1, 'no frames');
  }],
];

const wanted = process.argv.slice(2);
let ok = true;
for (const [label, id, options, assertions] of scenarios) {
  if (wanted.length && !wanted.includes(label)) continue;
  ok = (await scenario(label, id, options, assertions)) && ok;
}
process.exit(ok ? 0 : 1);
