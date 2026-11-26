/*
 * MEMREC — background service worker.
 * The toolbar icon opens the popup (manifest action.default_popup). This
 * opens the tutorial page on first install and when the panel on YouTube
 * asks for the library.
 */
'use strict';

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === 'memrec:openLibrary') chrome.runtime.openOptionsPage();
});
