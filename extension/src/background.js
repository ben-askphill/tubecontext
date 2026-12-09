// @ts-check
import { PAGE_FNS } from './page-fns.js';

const WATCH_URL = 'https://www.youtube.com/watch';
const HINT = 'Open a YouTube video, then click TubeContext';

chrome.action.onClicked.addListener(async (tab) => {
  const tabId = tab.id;
  if (tabId === undefined) return;
  if (!tab.url?.startsWith(WATCH_URL)) {
    await chrome.action.setTitle({ tabId, title: HINT });
    await chrome.action.setBadgeText({ tabId, text: '!' });
    return;
  }
  await chrome.action.setBadgeText({ tabId, text: '' });
  await chrome.scripting.executeScript({ target: { tabId }, files: ['src/content/loader.js'] });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  if (message?.type !== 'page-call' || tabId === undefined || !Object.hasOwn(PAGE_FNS, message.fn)) return;
  const fn = PAGE_FNS[/** @type {keyof typeof PAGE_FNS} */ (message.fn)];
  chrome.scripting
    .executeScript({
      target: { tabId },
      world: 'MAIN',
      func: /** @type {(...args: any[]) => any} */ (fn),
      args: Array.isArray(message.args) ? message.args : [],
    })
    .then(([first]) => sendResponse({ ok: true, result: first?.result }))
    .catch((e) => sendResponse({ ok: false, error: String(e?.message ?? e) }));
  return true;
});
