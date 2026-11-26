/*
 * MEMREC — background service worker.
 *
 * - The toolbar icon opens the popup (manifest action.default_popup).
 * - Opens the tutorial page on first install and when the panel asks for help.
 * - Hands the chosen language's strings to the content script, which can't
 *   read extension files itself.
 * - Shows "OFF" on the toolbar icon while MEMREC is switched off.
 */
'use strict';

function showEnabled(settings) {
  const off = !!settings && settings.enabled === false;
  chrome.action.setBadgeText({ text: off ? 'OFF' : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get('settings').then((r) => showEnabled(r.settings));
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) showEnabled(changes.settings.newValue);
});
chrome.storage.local.get('settings').then((r) => showEnabled(r.settings));

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return undefined;
  if (message.type === 'memrec:openHelp') {
    chrome.runtime.openOptionsPage();
    return undefined;
  }
  if (message.type === 'memrec:messages' && /^[a-z]{2}$/.test(message.language)) {
    fetch(chrome.runtime.getURL('_locales/' + message.language + '/messages.json'))
      .then((res) => res.json())
      .then(sendResponse, () => sendResponse(null));
    return true; // answer asynchronously
  }
  return undefined;
});
