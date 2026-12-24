// ==UserScript==
// @name         ABook Requests Unread Badge
// @namespace    https://abook.link/userscripts/requests-unread
// @version      1.0.6
// @description  Counts open requests with unread posts beside the forum's Requests button.
// @match        https://abook.link/*
// @run-at       document-idle
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-requests-unread-badge.user.js
// @downloadURL  https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-requests-unread-badge.user.js
// ==/UserScript==

(() => {
  'use strict';
  const tag = 'requests-21';
  const nav = 'nav.abook-nav[aria-label="Main"]';
  const marker = 'data-abook-requests-unread';
  const limit = 25;
  const interval = 120_000;
  const api = new URL('/api/discussions', location.origin);
  api.search = new URLSearchParams({
    'filter[tag]': tag, 'filter[requestStatus]': 'open', 'filter[unread]': '1',
    'page[limit]': String(limit), sort: '-lastPostedAt', include: 'tags'
  });
  let count = 0, partial = false, inFlight = false, accountId = null, lastCheck = 0, lastPath = location.pathname;

  function readTime(value) {
    return typeof value === 'string' ? (Date.parse(value) || 0) : (value?.getTime?.() || 0);
  }

  function session() {
    const app = window.flarum?.core?.app ?? window.app;
    const user = app?.session?.user;
    if (typeof user?.id === 'function') return {
      id: String(user.id() ?? ''), cutoff: readTime(user.markedAllAsReadAt?.())
    };
    if (app?.session && app.session.user === null) return null;
    try {
      const state = JSON.parse(document.querySelector('#flarum-json-payload')?.textContent || '{}');
      const id = Number(state.session?.userId);
      if (id > 0) {
        const me = state.resources?.find(row => row.type === 'users' && Number(row.id) === id);
        return { id: String(id), cutoff: readTime(me?.attributes?.markedAllAsReadAt) };
      }
    } catch {}
    return null;
  }

  function requestsLink() {
    return [...document.querySelectorAll(nav + ' a[href]')].find(link =>
      link.origin === location.origin && link.pathname.replace(/\/$/, '') === '/t/' + tag
    );
  }

  function paint() {
    const link = requestsLink();
    if (!link) return;
    let badge = link.querySelector('[' + marker + ']');
    if (!count || session()?.id !== accountId) {
      badge?.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.setAttribute(marker, '');
      badge.style.cssText = 'display:inline-block;margin-inline-start:.4em;padding:0 .38em;' +
        'border-radius:1em;background:#e4b84b;color:#191408;font-size:.75em;' +
        'font-weight:700;line-height:1.45;text-align:center;vertical-align:middle';
      link.append(badge);
    }
    const label = String(count) + (partial ? '+' : '');
    if (badge.textContent !== label) {
      badge.textContent = label;
      const detail = (partial ? 'At least ' : '') + count + ' unread open request' + (count === 1 && !partial ? '' : 's');
      badge.title = detail;
      badge.setAttribute('aria-label', detail);
    }
  }

  async function check(force = false) {
    if (document.hidden || inFlight || !requestsLink()) return;
    const account = session();
    if ((account?.id ?? null) !== accountId) {
      accountId = account?.id ?? null;
      lastCheck = 0;
      count = 0;
      paint();
    }
    if (!accountId || Date.now() - lastCheck < (force ? 15000 : interval - 1000)) return;
    lastCheck = Date.now();
    inFlight = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const ids = new Set();
      let more = false;
      for (let pageIndex = 0; pageIndex < 3; pageIndex++) {
        const url = new URL(api);
        url.searchParams.set('page[offset]', String(pageIndex * limit));
        const response = await fetch(url, {
          credentials:'same-origin', redirect:'error', cache:'no-store', signal:controller.signal,
          headers:{Accept:'application/vnd.api+json'}
        });
        if (!response.ok) throw new Error('Requests list unavailable');
        const page = await response.json();
        if (!Array.isArray(page.data)) throw new Error('Unexpected requests list');
        const current = session();
        if (!current || current.id !== account.id) throw new Error('Forum account changed');
        const tags = new Set((page.included || []).filter(row => row.type === 'tags' &&
          (row.attributes?.slug === tag || (String(row.id) === '21' && row.attributes?.slug === 'requests'))).map(row => String(row.id)));
        for (const row of page.data) {
          const a = row.attributes || {};
          const attached = row.relationships?.tags?.data;
          if (row.type !== 'discussions' || !row.id || a.isHidden ||
              !Array.isArray(attached) || !attached.some(t => tags.has(String(t.id))) ||
              a.abookRequestStatus !== 'open') continue;
          const readTo = Number(a.lastReadPostNumber ?? 0);
          const postedTo = Number(a.lastPostNumber ?? 0);
          const postedAt = Date.parse(a.lastPostedAt || (postedTo <= 1 ? a.createdAt : ''));
          if (readTo >= 0 && (readTo === 0 || postedTo > readTo) && postedAt > current.cutoff) ids.add(String(row.id));
        }
        more = Boolean(page.links?.next);
        if (!more) break;
      }
      count = ids.size;
      partial = more;
    } catch {
      count = 0;
    } finally {
      clearTimeout(timer);
      inFlight = false;
      paint();
    }
  }

  let update;
  new MutationObserver(() => {
    if (update) return;
    update = setTimeout(() => {
      update = null;
      paint();
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        check(true);
      } else if (!lastCheck || (session()?.id ?? null) !== accountId) check();
    }, 100);
  }).observe(document.body, { childList:true, subtree:true });
  window.addEventListener('focus', () => check(true));
  document.addEventListener('visibilitychange', () => check(true));
  setInterval(check, interval);
  check();
})();
