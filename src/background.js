/*
 * MEMREC — background service worker.
 * Opens the library page from the toolbar icon, on first install, and when
 * the panel on YouTube asks for it.
 */
'use strict';

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === 'memrec:openLibrary') chrome.runtime.openOptionsPage();
});
