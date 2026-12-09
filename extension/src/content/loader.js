// @ts-check
// Content scripts cannot use static import, so this classic script loads main.js once.
/** @type {any} */ (globalThis).__tubecontext ??= import(chrome.runtime.getURL('src/content/main.js'));
/** @type {any} */ (globalThis).__tubecontext.then((/** @type {any} */ m) => m.toggle());
