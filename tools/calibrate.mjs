// Downloads a video's storyboard, runs the detector and writes a contact sheet of the chosen frames.
// Usage: node tools/calibrate.mjs <videoId> [...]   Output: tests/e2e/out/calibrate/<videoId>/
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { selectKeyframes } from '../extension/src/core/detect.js';
import { formatClock } from '../extension/src/core/format.js';
import { lumaGrid } from '../extension/src/core/signature.js';
import { parseStoryboardSpec, pickLevel, sheetCount, sheetUrl, thumbRect } from '../extension/src/core/storyboard.js';

const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const OUT = path.resolve(import.meta.dirname, '../tests/e2e/out/calibrate');
const PER_SHEET = 48;

async function readWatchPage(id) {
  const res = await fetch(`https://www.youtube.com/watch?v=${id}`, {
    headers: { 'user-agent': USER_AGENT, 'accept-language': 'en-US,en;q=0.9', cookie: 'SOCS=CAI' },
  });
  const html = await res.text();
  const unescape = (s) => JSON.parse(`"${s}"`);
  const spec = html.match(/"playerStoryboardSpecRenderer":\{"spec":"([^"]+)"/)?.[1];
  const title = html.match(/"videoDetails":\{"videoId":"[^"]+","title":"((?:[^"\\]|\\.)*)"/)?.[1];
  const lengthS = html.match(/"lengthSeconds":"(\d+)"/)?.[1];
  if (!spec || !title || !lengthS) throw new Error(`No storyboard for ${id}`);
  return { spec: unescape(spec), title: unescape(title), lengthS: Number(lengthS) };
}

async function downloadSheet(level, n, dir) {
  const file = path.join(dir, `sheet-${n}.img`);
  if (!fs.existsSync(file)) {
    const res = await fetch(sheetUrl(level, n), { headers: { 'user-agent': USER_AGENT } });
    if (!res.ok) throw new Error(`Sheet ${n} returned ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  const probe = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file,
  ]);
  const [width] = probe.toString().trim().split(',').map(Number);
  const rgba = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {
    maxBuffer: 1 << 30,
  });
  return { file, width, rgba };
}

async function calibrate(id) {
  const dir = path.join(OUT, id);
  fs.mkdirSync(dir, { recursive: true });
  const { spec, title, lengthS } = await readWatchPage(id);
  const level = pickLevel(parseStoryboardSpec(spec));
  if (!level) throw new Error(`No usable storyboard level for ${id}`);

  const signatures = [];
  const sheets = [];
  for (let n = 0; n < sheetCount(level); n++) {
    const sheet = await downloadSheet(level, n, dir);
    sheets.push(sheet);
    for (let k = n * level.cols * level.rows; k < Math.min(level.count, (n + 1) * level.cols * level.rows); k++) {
      const r = thumbRect(level, k);
      signatures.push(lumaGrid(sheet.rgba, sheet.width, r.x, r.y, r.w, r.h));
    }
  }

  const intervalS = level.intervalMs / 1000;
  const { keyframes, liveFraction, masked } = selectKeyframes(signatures, intervalS);
  const holds = keyframes.filter((k) => k.kind === 'hold').length;
  const perMinute = keyframes.length / (lengthS / 60);
  console.log(
    `${id} ${title.slice(0, 40)} | ${Math.round(lengthS / 60)} min, ${signatures.length} samples every ${intervalS}s | ` +
      `live ${(liveFraction * 100).toFixed(0)}%${masked ? ' masked' : ''} | ` +
      `${keyframes.length} frames (${holds} hold, ${keyframes.length - holds} motion), ${perMinute.toFixed(2)} per minute`,
  );

  const tiles = keyframes.map((k, i) => {
    const r = thumbRect(level, k.index);
    const tile = path.join(dir, `frame-${String(i).padStart(3, '0')}.png`);
    execFileSync('magick', [
      sheets[r.sheet].file, '-crop', `${r.w}x${r.h}+${r.x}+${r.y}`, '+repage',
      '-gravity', 'SouthWest', '-fill', 'yellow', '-undercolor', 'black', '-pointsize', '16',
      '-annotate', '+2+2', `${formatClock(k.index * intervalS)} ${k.kind}`, tile,
    ]);
    return tile;
  });
  for (let p = 0; p * PER_SHEET < tiles.length; p++) {
    execFileSync('magick', [
      'montage', ...tiles.slice(p * PER_SHEET, (p + 1) * PER_SHEET),
      '-tile', '8x', '-geometry', '240x135+2+2', '-background', '#222', path.join(dir, `contact-${p}.jpg`),
    ]);
  }
  for (const tile of tiles) fs.rmSync(tile);
  console.log(`  contact sheets: ${dir}`);
}

const ids = process.argv.slice(2);
if (ids.length === 0) {
  console.error('Usage: node tools/calibrate.mjs <videoId> [...]');
  process.exit(2);
}
for (const id of ids) await calibrate(id);
