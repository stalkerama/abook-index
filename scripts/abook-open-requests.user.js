// ==UserScript==
// @name         ABook - Open Requests
// @namespace    abook-requests-open
// @version      1.2.1
// @description  Open the ABook Requests section with the Open filter selected.
// @match        https://abook.link/*
// @run-at       document-start
// @grant        none
// @updateURL    https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-open-requests.user.js
// @downloadURL  https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-open-requests.user.js
// ==/UserScript==

(() => {
  'use strict';
  const key = 'filter[requestStatus]';
  const isRequests = url => url.origin === location.origin &&
    url.pathname.replace(/\/$/, '') === '/t/requests-21';

  function openInstead(url) {
    if (!isRequests(url) || url.searchParams.has(key)) return null;
    url.searchParams.set(key, 'open');
    return url.href;
  }

  let fromRequests = false;
  try { fromRequests = isRequests(new URL(document.referrer)); } catch {}
  const here = new URL(location.href);
  const direct = !fromRequests && openInstead(here);
  if (direct) {
    location.replace(direct);
    return;
  }

  window.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey ||
        event.metaKey || event.shiftKey || event.altKey) return;
    if (isRequests(new URL(location.href))) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.hasAttribute('download') ||
        (link.target && link.target.toLowerCase() !== '_self')) return;
    const target = openInstead(new URL(link.href, location.href));
    if (!target) return;
    // Go straight to the filtered page, before the forum starts its own navigation.
    event.preventDefault();
    event.stopImmediatePropagation();
    location.assign(target);
  }, true);
})();
