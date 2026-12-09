// @ts-check
// Each function runs in the page's own JavaScript world through chrome.scripting,
// so it is serialized and must not reference anything outside its own body.

/** @typedef {{ok: true, videoId: string, title: string, author: string, lengthS: number,
 *   isLive: boolean, adShowing: boolean, storyboardSpec: string|null,
 *   clientVersion: string, hl: string, qualityLevels: string[]} |
 *   {ok: false, reason: string}} VideoInfo */

/** @returns {VideoInfo} */
function readVideo() {
  const player = /** @type {any} */ (document.querySelector('#movie_player'));
  const response = player?.getPlayerResponse?.();
  const details = response?.videoDetails;
  if (!details) return { ok: false, reason: 'The player is not ready yet. Wait a moment and click again.' };
  const urlId = new URL(location.href).searchParams.get('v');
  if (details.videoId !== urlId) {
    return { ok: false, reason: 'The page has not finished loading this video. Click again in a moment.' };
  }
  const ytcfg = /** @type {any} */ (window).ytcfg;
  return {
    ok: true,
    videoId: details.videoId,
    title: String(details.title ?? ''),
    author: String(details.author ?? ''),
    lengthS: Number(details.lengthSeconds),
    isLive: Boolean(details.isLive),
    adShowing: player.classList.contains('ad-showing'),
    storyboardSpec: response.storyboards?.playerStoryboardSpecRenderer?.spec ?? null,
    clientVersion: String(ytcfg?.get?.('INNERTUBE_CLIENT_VERSION') ?? ''),
    hl: String(ytcfg?.get?.('HL') ?? 'en'),
    qualityLevels: player.getAvailableQualityLevels?.() ?? [],
  };
}

/**
 * @param {string} level
 * @returns {string} the quality that was preferred before
 */
function setQuality(level) {
  const player = /** @type {any} */ (document.querySelector('#movie_player'));
  const previous = player.getPreferredQuality?.() ?? 'auto';
  player.setPlaybackQualityRange(level, level);
  return previous;
}

export const PAGE_FNS = Object.freeze({ readVideo, setQuality });
