// ==UserScript==
// @name         ABook Discussions
// @namespace    https://abook.link/userscripts/discussions
// @version      1.3.17
// @description  Recent posts from selected boards, plus replies to book releases.
// @match        https://abook.link/*
// @run-at       document-start
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-discussions.user.js
// @downloadURL  https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-discussions.user.js
// ==/UserScript==

(() => {
  'use strict';
  // Keep a stable guard across future versions and honor earlier installed copies.
  const legacyGuard = '__abookDiscussions135';
  if (window.__abookDiscussions || window[legacyGuard]) return;
  window.__abookDiscussions = '1.3.17';
  window[legacyGuard] = true;
  const route = '/all?abookDiscussions=1';
  let ownedEntry;
  const onIndex = /^\/all\/?$/;
  function isFeed() {
    if (!onIndex.test(location.pathname)) return false;
    const params = new URL(location.href).searchParams;
    const entry = window.navigation?.currentEntry?.key;
    if (params.get('abookDiscussions') === '1') {
      ownedEntry = entry || undefined;
      return true;
    }
    // A same-entry URL cleanup must not close the feed. A real navigation or
    // native search has a different entry or explicit search parameters.
    if (entry === ownedEntry && (params.has('q') || params.has('search'))) ownedEntry = undefined;
    return Boolean(ownedEntry && entry === ownedEntry && !params.size);
  }
  // Optional local exception for an explicitly selected tag visible to this account.
  // Set abookDiscussions.allowedHiddenTag.<account-id> to its exact numeric tag ID.
  // No hidden-board names or IDs are bundled, and forum permissions remain authoritative.
  function localBoardException(tag) {
    const account = readSession().id;
    if (!account) return false;
    try {
      const id = localStorage.getItem('abookDiscussions.allowedHiddenTag.' + account);
      return /^\d+$/.test(id || '') && id === String(tag?.id);
    } catch { return false; }
  }
  const excludedThreadTitles = new Set(['count to one million using pictures']);
  const navSelector = 'nav.abook-nav[aria-label="Main"]';
  const both = new Set([
    'announcements', 'help and information', 'help information',
    'introduction', 'introductions',
    'review recommendation', 'reviews recommendations', 'reviews and recommendations',
    'review and recommendation', 'review recommendations', 'software and hardware',
    'software hardware', 'off topic', 'offtopic',
  ]);
  // Exact board names/slugs. Do not infer a release board from the thread title.
  const release = new Set([
    'book releases', 'audiobook releases', 'ebook releases', 'book release',
    'audiobook release', 'ebooks', 'audiobooks', 'audio books', 'books',
    'book posts', 'book post', 'audiobook posts', 'ebook posts', 'releases',
    // Genre boards are top-level tags on the current forum, not children
    // of a Book Releases tag. Non-fiction and collection children inherit scope.
    'action and adventure', 'drama', 'fantasy paranormal urban fantasy',
    'crime mystery thriller', 'horror', 'science fiction',
    'steampunk dystopian post apocalyptic', 'general fiction', 'historical fiction',
    'kids children', 'humor comedy', 'pseudoscience metaphysical conspiracy unexplained',
    'non fiction', 'classics', 'romance', 'chick lit', 'erotic', 'foreign',
    'westerns', 'other stuff', 'series collections',
  ]);
  const outside = new Set(['requests', 'book requests', 'audiobook requests', 'review request misc', 'review requests misc']);
  const normalize = (value) => String(value || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const labels = (tag) => [normalize(tag?.attributes?.name), normalize(tag?.attributes?.slug)].filter(Boolean);
  const rel = (item, key) => item?.relationships?.[key]?.data;
  const is = (set, tag) => labels(tag).some((label) => set.has(label));
  const lineage = (tag, tags) => {
    const parents = [];
    const visited = new Set();
    while (tag && !visited.has(tag.id)) {
      parents.push(tag);
      visited.add(tag.id);
      tag = tags.get(String(rel(tag, 'parent')?.id ?? tag.attributes?.parentId ?? ''));
    }
    return parents;
  };
  const hiddenBoard = tag => tag?.attributes?.isHidden === true ||
    labels(tag).some(label => label === 'hidden' || label.startsWith('hidden '));
  const allowedBoard = (tag,tags) => localBoardException(tag) ||
    !lineage(tag,tags).some(hiddenBoard);
  function leafBoards(boards,tags) {
    const parentIds = new Set(boards.flatMap(tag => lineage(tag,tags).slice(1).map(parent => parent.id)));
    return boards.filter(tag => !parentIds.has(tag.id));
  }
  function classify(discussion, tags, number) {
    const attached = rel(discussion, 'tags');
    if (!Array.isArray(attached)) return null;
    const boards = attached.map(({ id }) => tags.get(String(id))).filter(Boolean);
    if (!boards.length || boards.length !== attached.length) return null;
    const leaves = leafBoards(boards,tags);
    // A mixed public/hidden discussion must not leak into this feed.
    if (!leaves.length || leaves.some(tag => !allowedBoard(tag,tags))) return null;
    if (leaves.some(tag => localBoardException(tag)) || boards.some(tag => is(both,tag))) return 'discussion';
    const unrelated = leaves.some((tag) => lineage(tag, tags).some((t) => is(outside, t)));
    return !unrelated && number > 1 && Number(discussion.attributes?.commentCount) > 1 && leaves.some((tag) => lineage(tag, tags).some((t) => is(release, t)))
      ? 'release' : null;
  }
  function readSession() {
    const user = window.flarum?.core?.app?.session?.user ?? window.app?.session?.user;
    if (user && typeof user.markedAllAsReadAt === 'function') {
      const stamp = user.markedAllAsReadAt();
      return { signedIn: true, id: String(user.id?.() ?? ''), cutoff: (stamp?.getTime?.() ?? Date.parse(stamp || '')) || 0 };
    }
    try {
      const payload = JSON.parse(document.querySelector('#flarum-json-payload')?.textContent || '{}');
      const id = Number(payload.session?.userId);
      if (!(id > 0)) return { signedIn: false, cutoff: 0 };
      const me = (payload.resources || []).find((item) => item.type === 'users' && Number(item.id) === id);
      return { signedIn: true, id: String(id), cutoff: Date.parse(me?.attributes?.markedAllAsReadAt || '') || 0 };
    } catch {
      return { signedIn: false, cutoff: 0 };
    }
  }
  let confirmedAccount;
  const confirmedReads = new Map();
  function readPosition(account,id) {
    if (confirmedAccount !== account) {
      confirmedAccount = account;
      confirmedReads.clear();
    }
    return confirmedReads.get(String(id)) || 0;
  }
  function rows(page, tags) {
    const read = readSession();
    const people = new Map();
    for (const item of page.included || []) {
      if (item.type === 'tags' && !tags.has(String(item.id))) tags.set(String(item.id), item);
      if (item.type === 'users') people.set(String(item.id), item.attributes);
    }
    return page.data.flatMap((d) => {
      const a = d.attributes || {};
      if (excludedThreadTitles.has(normalize(a.title))) return [];
      const number = Number(a.lastPostNumber || (Number(a.commentCount) === 1 ? 1 : 0));
      if (d.type !== 'discussions' || a.isHidden || !/^\d+$/.test(String(d.id)) || !Number.isSafeInteger(number) || number < 1) return [];
      const kind = classify(d, tags, number);
      const timestamp = Date.parse(a.lastPostedAt || (number === 1 ? a.createdAt : ''));
      if (!kind || !Number.isFinite(timestamp)) return [];
      const userId = rel(d, 'lastPostedUser')?.id || (number === 1 ? rel(d, 'user')?.id : null);
      // Own activity stays visible, but never indicates unread.
      const ownLatest = Boolean(read.id && userId != null && String(userId) === read.id);
      const person = people.get(String(userId));
      const boards = (rel(d, 'tags') || []).map(({id}) => tags.get(String(id))).filter(Boolean);
      const leaves = leafBoards(boards,tags);
      const leaf = leaves.find(t => localBoardException(t) || is(both,t)) || leaves[0];
      const slug = leaf?.attributes?.slug;
      const position = Math.max(Number(a.lastReadPostNumber ?? 0) || 0,readPosition(read.id,d.id));
      const hasReadState = read.signedIn || a.lastReadPostNumber != null;
      const unread = !ownLatest && hasReadState && timestamp > read.cutoff && number > position;
      return [{id:String(d.id), number, timestamp, unread, href:'/d/' + d.id + '/' + number,
        title:a.title || 'Untitled discussion', board:leaf?.attributes?.name || '',
        boardHref:typeof slug === 'string' && slug ? '/t/' + encodeURIComponent(slug) : '',
        replies:Math.max(0,(Number(a.commentCount)||1)-1), author:person?.displayName || person?.username || ''}];
    });
  }

  const tagMap = new Map();
  const found = new Map();
  const seenThreads = new Set();
  const first = new URL('/api/discussions', location.origin);
  first.search = new URLSearchParams({sort:'-lastPostedAt',include:'tags,lastPostedUser,user','page[limit]':'50','page[offset]':'0'}).toString();
  let tagsLoaded = false;
  let filterTags = '';
  let next = first;
  let pending = false;
  function safeNext(value) {
    if (!value || typeof value !== 'string') return null;
    let url;
    try { url = new URL(value, location.origin); } catch { return null; }
    if (url.origin !== location.origin || url.pathname !== first.pathname) return null;
    for (const key of ['include', 'sort', 'page[limit]']) url.searchParams.set(key, first.searchParams.get(key));
    url.searchParams.delete('filter[tag]'); // Recent feed is filtered locally.
    return url;
  }
  async function get(url, abort) {
    const response = await fetch(url, {credentials:'same-origin',redirect:'error',
      headers:{Accept:'application/vnd.api+json'},signal:typeof AbortSignal.any === 'function' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.any([abort,AbortSignal.timeout(15000)]) : abort});
    if (response.status === 401 || response.status === 403) throw Error('Sign in to ABook.link to load Discussions.');
    if (!response.ok) throw Error('The forum returned HTTP ' + response.status + '.');
    const data = await response.json();
    if (!Array.isArray(data.data)) throw Error('The forum did not return a board or discussion list.');
    return data;
  }

  const el = (tag, value) => {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    return node;
  };
  const css = el('style');
  css.id = 'abd-feed-theme';
  css.textContent = '#abook-discussions{max-width:960px;margin:1rem auto;padding:0 1rem;color:inherit}' +
    '#abook-discussions .abd-bar{display:flex;align-items:center;gap:.65rem;flex-wrap:wrap}' +
    '#abook-discussions h2{margin:0 auto 0 0;font-size:1.45em}' +
    '#abook-discussions .abd-filters{display:inline-flex;align-items:center;gap:.25rem;flex-wrap:wrap}' +
    '#abook-discussions .abd-filters button[aria-pressed="true"]{background:var(--abd-accent,#e4b84b);border-color:var(--abd-accent,#e4b84b);color:#191408}' +
    '#abook-discussions .abd-filters button:focus-visible{outline:2px solid var(--text-color,CanvasText);outline-offset:3px}' +
    '#abook-discussions .abd-older[hidden]{display:none!important}' +
    '#abook-discussions table{width:100%;table-layout:auto}' +
    '#abook-discussions th,#abook-discussions td{padding:.5rem .65rem;text-align:left;vertical-align:middle}' +
    '#abook-discussions td:first-child{width:62%;overflow-wrap:anywhere}' +
    '#abook-discussions .meta,#abook-discussions small{display:block}' +
    '#abook-discussions time{white-space:nowrap}' +
    '#abook-discussions .abd-unread .name{font-weight:700}' +
    '#abook-discussions .abd-unread-label{font:inherit;font-size:.8em;font-weight:600;color:var(--link-color,inherit);border:0;padding:0;background:transparent;cursor:pointer}' +
    '#abook-discussions .abd-unread-label:hover:not(:disabled),#abook-discussions .meta a:hover{text-decoration:underline}' +
    '#abook-discussions .abd-unread-label:focus-visible{outline:2px solid var(--text-color,CanvasText);outline-offset:3px}' +
    '#abook-discussions .abd-unread-label:disabled{opacity:.55;cursor:wait}' +
    '#abook-discussions .abd-state{width:5rem;white-space:nowrap}' +
    '#abook-discussions [role=status]{min-height:1.5em}' +
    '#abook-discussions .abd-older{margin-top:.75rem;background:var(--abd-accent,#e4b84b);border:1px solid var(--abd-accent,#e4b84b);color:#191408;font-weight:650}' +
    '#abook-discussions .abd-older:hover:not(:disabled){filter:brightness(1.08)}' +
    '#abook-discussions .abd-older:focus-visible{outline:2px solid var(--text-color,CanvasText);outline-offset:3px}' +
    '#abook-discussions .abd-older:disabled{opacity:.55}' +
    '#abook-discussions-link{position:relative}' +
    '#abook-discussions-link:has(>.abd-unread-badge){padding-inline:3px}' +
    '#abook-discussions-link .abd-unread-badge{display:inline-block;margin-inline-start:.4em;padding:0 .38em;border-radius:1em;background:#e4b84b;color:#191408;font-size:.75em;font-weight:700;line-height:1.45;text-align:center;vertical-align:middle;white-space:nowrap;flex-shrink:0}' +
    'html.abd-active nav.abook-nav .abd-peer{border-bottom-color:transparent!important;box-shadow:none!important;text-decoration:none!important}' +
    'html.abd-active nav.abook-nav .abd-peer::after{content:none!important}' +
    'html.abd-active:has(nav.abook-nav) #content:not(:has(nav.abook-nav)),.abd-native,.abd-hide-random{display:none!important}';
  function applyTheme() {
    if (!document.documentElement) return;
    if (!css.isConnected) (document.head || document.documentElement).append(css);
    if (document.documentElement.classList.contains('abd-active') !== isFeed())
      document.documentElement.classList.toggle('abd-active',isFeed());
  }
  applyTheme();
  const panel = el('section');
  panel.id = 'abook-discussions';
  const bar = el('div');
  bar.className = 'abd-bar';
  let unreadOnly = false;
  const allButton = el('button', 'All');
  const unreadButton = el('button', 'Unread only');
  const filters = el('div');
  filters.className = 'abd-filters';
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', 'Discussion filter');
  const refresh = el('button', 'Refresh');
  const more = el('button', 'Load older threads');
  for (const button of [allButton, unreadButton, refresh, more]) {
    button.type = 'button';
    button.className = 'Button';
  }
  allButton.setAttribute('aria-pressed', 'true');
  unreadButton.setAttribute('aria-pressed', 'false');
  filters.append(allButton, unreadButton);
  more.classList.add('abd-older');
  bar.append(el('h2', 'Discussions'), filters, refresh);
  const status = el('p');
  status.setAttribute('role', 'status');
  const table = el('table');
  table.className = 'abook-table abook-table--topics';
  const head = el('thead');
  const heading = el('tr');
  for (const name of ['Topic','Replies','Last activity','Unread']) {
    const th = el('th', name);
    th.scope = 'col';
    if (name === 'Unread') th.className = 'abd-state';
    heading.append(th);
  }
  head.append(heading);
  const list = el('tbody');
  table.append(head, list);
  panel.append(bar, status, table, more);

  function draw() {
    const ordered = [...found.values()].sort((a,b)=>b.timestamp-a.timestamp || b.id.localeCompare(a.id,undefined,{numeric:true}));
    list.replaceChildren(...ordered.map((row) => {
      const tr = el('tr');
      tr.dataset.id = row.id;
      const topic = el('td');
      const link = el('a',row.title);
      link.className = 'abook-row-link name';
      link.href = row.href;
      const board = el('div');
      board.className = 'meta';
      if (row.boardHref) {
        const boardLink = el('a',row.board);
        boardLink.href = row.boardHref;
        board.append(boardLink);
      } else board.textContent = row.board;
      const state = el('td');
      state.className = 'abd-state';
      topic.append(link);
      if (row.unread) {
        tr.classList.add('abd-unread');
        const badge = el('button','Unread');
        badge.type = 'button';
        badge.className = 'abd-unread-label';
        badge.title = 'Mark this discussion as read';
        badge.setAttribute('aria-label','Mark as read: ' + row.title);
        badge.disabled = markingRead.has(row.id);
        badge.addEventListener('click',() => markRead(row,badge));
        state.append(badge);
      }
      topic.append(board);
      const latest = el('td');
      const activity = el('a');
      activity.href = row.href;
      activity.className = 'abook-row-link';
      const time = el('time',new Date(row.timestamp).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}));
      time.dateTime = new Date(row.timestamp).toISOString();
      activity.append(time);
      latest.append(activity);
      if (row.author) latest.append(el('small',row.author));
      tr.append(topic,el('td',String(row.replies)),latest,state);
      return tr;
    }));
  }

  let generation = 0;
  let controller = new AbortController();
  let prefetch = null;
  function cancelRequests() {
    ++generation;
    controller.abort();
    controller = new AbortController();
    prefetch = null;
    pending = false;
  }
  async function visibleTags(signal) {
    const tags = new Map();
    let url = new URL('/api/tags?include=parent',location.origin);
    const visited = new Set();
    while (url) {
      if (visited.size >= 8 || visited.has(url.href)) throw Error('The forum returned an incomplete board list.');
      signal.throwIfAborted?.();
      visited.add(url.href);
      const page = await get(url,signal);
      for (const tag of [...(page.included || []),...page.data]) {
        if (tag.type === 'tags') tags.set(String(tag.id),tag);
      }
      url = page.links?.next ? new URL(page.links.next,location.origin) : null;
      if (url && (url.origin !== location.origin || url.pathname !== '/api/tags')) throw Error('Invalid board pagination link.');
    }
    return tags.values();
  }
  function boardFilter(tags, mode = 'all') {
    return [...new Set([...tags.values()].filter(tag => allowedBoard(tag,tags) && (
      (mode !== 'release' && (is(both,tag) || localBoardException(tag))) ||
      (mode !== 'discussion' && !is(outside,tag) && lineage(tag,tags).some(parent => is(release,parent)))))
      .map(tag => tag.attributes?.slug).filter(slug => typeof slug === 'string' && slug && !slug.includes(',')))].join(',');
  }

  const badgeInterval = 30_000;
  const badgeLimit = 50;
  let badgeAccount, badgeScope, badgeLabel = '', badgeCheckedAt = -Infinity, badgeBusy = false, badgeController;
  let badgeRows = new Map();
  const markingRead = new Set();
  function removeConfirmedReads(unread,account) {
    for (const [id,row] of unread) if (row.number <= readPosition(account,id)) unread.delete(id);
    return unread;
  }
  function updateBadge(unread,account) {
    badgeAccount = account;
    badgeRows = removeConfirmedReads(new Map(unread),account);
    badgeLabel = badgeRows.size ? String(badgeRows.size) : '';
    paintBadge();
  }
  async function markRead(row,button) {
    const account = readSession().id;
    if (!account || !row.unread || markingRead.has(row.id)) return;
    markingRead.add(row.id);
    button.disabled = true;
    try {
      const app = window.flarum?.core?.app ?? window.app;
      if (typeof app?.request !== 'function') throw Error('The forum is not ready. Try again.');
      const api = app.forum?.attribute?.('apiUrl') || '/api';
      const url = new URL(api.replace(/\/$/,'') + '/discussions/' + row.id,location.origin);
      if (url.origin !== location.origin || url.pathname !== '/api/discussions/' + row.id)
        throw Error('Unexpected forum API address.');
      const result = await app.request({method:'PATCH',url:url.href,body:{data:{
        type:'discussions',id:row.id,attributes:{lastReadPostNumber:row.number}
      }}});
      const data = result?.data;
      const attrs = data?.attributes || {};
      const confirmed = Number(attrs.lastReadPostNumber);
      if (data?.type !== 'discussions' || String(data.id) !== row.id ||
          !Number.isSafeInteger(confirmed) || confirmed < row.number) throw Error('The forum did not confirm that the discussion was read.');
      if (readSession().id !== account) return;
      const position = Math.max(readPosition(account,row.id),confirmed);
      confirmedReads.set(row.id,position);
      try { app.store?.pushPayload?.(result); } catch { /* The server already confirmed the read. */ }
      const latest = found.get(row.id);
      if (latest && Number(attrs.lastPostNumber) > latest.number) {
        latest.number = Number(attrs.lastPostNumber);
        latest.href = '/d/' + row.id + '/' + latest.number;
        latest.timestamp = Date.parse(attrs.lastPostedAt || '') || latest.timestamp;
      }
      if (latest && latest.number <= position) {
        if (unreadOnly) found.delete(row.id);
        else latest.unread = false;
      }
      if (badgeAccount === account) {
        const counted = badgeRows.get(row.id);
        const newest = Number(attrs.lastPostNumber);
        if (counted && newest > position && newest > counted.number) {
          badgeRows.set(row.id,{...counted,number:newest});
        }
        updateBadge(badgeRows,account);
      }
      if (isFeed() && !pending) status.textContent = unreadOnly ?
        (found.size ? found.size + (found.size === 1 ? ' unread thread' : ' unread threads') : 'No unread discussions.') :
        found.size + ' threads � newest activity first';
    } catch (error) {
      if (isFeed() && readSession().id === account) status.textContent = 'Could not mark as read: ' + (error.message || 'Please try again.');
    } finally {
      markingRead.delete(row.id);
      if (isFeed()) draw();
    }
  }
  function paintBadge(link = document.getElementById('abook-discussions-link')) {
    if (!link) return;
    let badge = link.querySelector('.abd-unread-badge');
    if (!badgeLabel || readSession().id !== badgeAccount) {
      badge?.remove();
      return;
    }
    if (!badge) {
      badge = el('span');
      badge.className = 'abd-unread-badge';
      link.append(badge);
    }
    if (badge.textContent !== badgeLabel) {
      badge.textContent = badgeLabel;
      badge.title = badgeLabel + (badgeLabel === '1' ? ' unread thread' : ' unread threads');
      badge.setAttribute('aria-label', badge.title);
    }
  }

  async function collectUnread(scope, signal, current, withAuthors = false) {
      const { tags, discussions, releases } = scope;
      const unread = new Map();
      // The API supports sorting by comment count. Release boards only
      // qualify when there are replies, so once a one-comment topic appears
      // in descending order, no remaining release topic can qualify.
      for (const [filter, repliesOnly] of [[discussions,false],[releases,true]]) {
        if (!filter) continue;
        const seen = new Set();
        let offset = 0, previousCount = Infinity;
        for (;;) {
          if (!current()) return null;
          signal.throwIfAborted?.();
          const url = new URL(first);
          url.search = new URLSearchParams({sort:repliesOnly ? '-commentCount' : '-lastPostedAt',include:withAuthors ? 'tags,lastPostedUser,user' : 'tags',
            'filter[tag]':filter,'filter[unread]':'1','page[limit]':String(badgeLimit),'page[offset]':String(offset)});
          const page = await get(url,signal);
          if (!current()) return null;
          if (!page.data.length) break;
          const ids = page.data.map(row => String(row.id));
          if (!ids.some(id => !seen.has(id))) throw Error('Unread pagination repeated a page.');
          for (const id of ids) seen.add(id);
          if (repliesOnly) {
            for (const item of page.data) {
              const rawCount = item.attributes?.commentCount;
              const count = rawCount == null || String(rawCount).trim() === '' ? NaN : Number(rawCount);
              if (!Number.isSafeInteger(count) || count < 0 || count > previousCount)
                throw Error('The forum did not sort unread release topics by reply count.');
              previousCount = count;
            }
          }
          for (const row of rows(page,tags)) if (row.unread) unread.set(row.id,row);
          if (repliesOnly && previousCount <= 1) break;
          offset += page.data.length;
          const rawTotal = page.meta?.page?.total;
          const total = rawTotal == null || String(rawTotal).trim() === '' ? NaN : Number(rawTotal);
          if (!page.links?.next && (Number.isFinite(total) ? offset >= total : page.data.length < badgeLimit)) break;
        }
      }
      return current() && !signal.aborted ? removeConfirmedReads(unread,readSession().id) : null;
  }

  async function checkBadge() {
    if (document.hidden || badgeBusy || (pending && unreadOnly) || !document.getElementById('abook-discussions-link')) return;
    const account = readSession().id;
    if (account !== badgeAccount) {
      badgeAccount = account;
      badgeScope = undefined;
      badgeRows.clear();
      badgeLabel = '';
      badgeCheckedAt = -Infinity;
      paintBadge();
    }
    if (!account || Date.now() - badgeCheckedAt < badgeInterval - 1000) return;
    badgeCheckedAt = Date.now();
    badgeBusy = true;
    const ac = badgeController = new AbortController();
    const timeout = setTimeout(() => ac.abort(), 20000);
    try {
      if (!badgeScope) {
        const tags = new Map();
        for (const tag of await visibleTags(ac.signal)) tags.set(String(tag.id), tag);
        if (readSession().id !== account) return;
        badgeScope = {
          tags, discussions: boardFilter(tags,'discussion'), releases: boardFilter(tags,'release')
        };
      }
      const unread = await collectUnread(badgeScope,ac.signal,() => !document.hidden && readSession().id === account);
      if (!unread) return;
      updateBadge(unread,account);
    } catch {
      // Keep the last verified count during brief network failures.
    } finally {
      clearTimeout(timeout);
      badgeBusy = false;
      badgeController = undefined;
      paintBadge();
    }
  }

  function prime(url, token) {
    if (!url) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (token !== generation || !isFeed() || pending || prefetch || next?.href !== url.href) return;
      const entry = {href:url.href};
      prefetch = entry;
      entry.promise = get(url,controller.signal).catch(() => {
        if (prefetch === entry) prefetch = null;
        return null;
      });
    }));
  }
  async function load(reset = false) {
    if (pending || (!next && !reset)) return;
    if (reset) cancelRequests();
    const token = generation, signal = controller.signal;
    let captured = false;
    pending = true;
    more.disabled = refresh.disabled = true;
    status.textContent = found.size ? (reset ? 'Refreshing.' : 'Loading older threads.') : 'Loading discussions.';
    try {
      if (!tagsLoaded) {
        const visible = await visibleTags(signal);
        if (token !== generation) return;
        tagMap.clear();
        for (const item of visible) tagMap.set(String(item.id),item);
        filterTags = boardFilter(tagMap);
        tagsLoaded = true;
      }
      if (!filterTags) {
        next = null;
        status.textContent = 'No matching boards are visible to this account.';
        return;
      }
      if (unreadOnly) {
        const account = readSession().id;
        next = null;
        if (!account) {
          found.clear();
          draw();
          status.textContent = 'Sign in to view unread discussions.';
          return;
        }
        const scope = {tags:tagMap, discussions:boardFilter(tagMap,'discussion'), releases:boardFilter(tagMap,'release')};
        badgeController?.abort();
        const unread = await collectUnread(scope,signal,() => token === generation && isFeed() && readSession().id === account,true);
        if (!unread || token !== generation || !isFeed()) return;
        found.clear();
        for (const [id,row] of unread) found.set(id,row);
        draw();
        status.textContent = unread.size ? unread.size + (unread.size === 1 ? ' unread thread' : ' unread threads') : 'No unread discussions.';
        badgeScope = scope;
        updateBadge(unread,account);
        badgeCheckedAt = Date.now();
        return;
      }
      let matches = 0;
      let current = reset || next === first ? new URL(first) : next;
      // The forum pages raw topics, not the filtered Discussions rows.
      // Fill the visible list across sparse pages, but bound each click.
      for (let scan = 0; current && scan < 4 && matches < 12; scan++) {
        current.searchParams.delete('filter[tag]');
        const cached = prefetch?.href === current.href ? prefetch : null;
        const page = (cached ? await cached.promise : null) || await get(current,signal);
        if (token !== generation || !isFeed()) return;
        if (prefetch === cached) prefetch = null;
        const result = rows(page,tagMap);
        if (reset && scan === 0) {
          found.clear();
          seenThreads.clear();
        }
        const ids = page.data.filter((thread) => thread.type === 'discussions').map((thread) => String(thread.id));
        const advanced = ids.some((id) => !seenThreads.has(id));
        for (const id of ids) seenThreads.add(id);
        for (const row of result) {
          if (!found.has(row.id)) matches++;
          found.set(row.id,row);
        }
        next = null;
        if (advanced) {
          next = safeNext(page.links?.next);
          if (next?.href === current.href) next = null;
          if (!next && /^\d+$/.test(current.searchParams.get('page[offset]') || '')) {
            next = new URL(current);
            const offset = Math.max(0, Number(current.searchParams.get('page[offset]')) || 0);
            next.searchParams.set('page[offset]', String(offset + page.data.length));
          }
        }
        draw();
        captured = reset;
        current = next;
        status.textContent = found.size ? found.size + ' threads � newest activity first' : 'Loading discussions.';
      }
      status.textContent = found.size ? found.size + ' threads � newest activity first' +
        (!matches && next ? ' � No matches in this batch.' : '') :
        next ? 'No matches in this batch. Try Load older threads.' : 'No matching discussions.';
    } catch (error) {
      if (token !== generation || !isFeed()) return;
      status.textContent = error.name === 'TimeoutError'
        ? 'The forum took too long to reply. Try Refresh.'
        : 'Could not load Discussions: ' + error.message;
    } finally {
      if (token === generation) {
        pending = false;
        refresh.disabled = false;
        more.disabled = !next;
        if (captured) prime(next,token);
      }
    }
  }
  function setUnreadOnly(value) {
    if (unreadOnly === value) return;
    if (pending) cancelRequests();
    unreadOnly = value;
    allButton.setAttribute('aria-pressed',String(!value));
    unreadButton.setAttribute('aria-pressed',String(value));
    more.hidden = value;
    found.clear();
    seenThreads.clear();
    next = first;
    draw();
    load(true);
  }
  allButton.addEventListener('click', () => setUnreadOnly(false));
  unreadButton.addEventListener('click', () => setUnreadOnly(true));
  refresh.addEventListener('click', () => load(true));
  window.addEventListener('pageshow', (event) => { if (event.persisted && isFeed()) load(true); });
  more.addEventListener('click', () => load());
  let scheduled = false;
  let opened = false;
  let hiddenHost;
  const activeClasses = ['active', 'is-active', 'abook-nav-btn--active'];
  const suppressed = new Map();
  let observedNav;
  let navObserver;
  function syncTabs(nav, active, ownLink) {
    if (nav !== observedNav) {
      navObserver?.disconnect();
      observedNav = nav;
      if (nav) {
        navObserver ||= new MutationObserver(queue);
        navObserver.observe(nav,{subtree:true,attributes:true,attributeFilter:['class','aria-current']});
      }
    }
    const peers = nav ? [...nav.querySelectorAll('a,button')].filter((link) => link !== ownLink) : [];
    const states = (link) => activeClasses.filter((name) => link.classList.contains(name));
    const current = (link) => link.getAttribute('aria-current');
    const markedCurrent = (link) => current(link) && current(link) !== 'false';
    const isRecent = (link) => /^recent$/i.test(link.textContent.trim()) ||
      /^\/recent\/?(?:[?#].*)?$/.test(link.getAttribute('href') || '');
    if (!active) {
      const params = new URL(location.href).searchParams;
      const restoreRecent = onIndex.test(location.pathname) && !params.has('q') && !params.has('search');
      if (restoreRecent && !nav) return;
      const alreadyActive = peers.some((link)=>states(link).length || markedCurrent(link));
      for (const [link, original] of suppressed) {
        link.classList.remove('abd-peer');
        if (restoreRecent && !alreadyActive && peers.includes(link) && isRecent(link)) {
          for (const name of original.classes) link.classList.add(name);
          if (original.aria) link.setAttribute('aria-current',original.aria);
        }
      }
      suppressed.clear();
      return;
    }
    if (!nav) return;
    for (const link of suppressed.keys()) if (!peers.includes(link)) suppressed.delete(link);
    for (const link of peers) {
      const classes = states(link);
      const aria = markedCurrent(link) ? current(link) : null;
      if (!isRecent(link) && !classes.length && !aria) continue;
      if (!suppressed.has(link)) suppressed.set(link,{classes:new Set(),aria:null});
      const original = suppressed.get(link);
      if (!link.classList.contains('abd-peer')) link.classList.add('abd-peer');
      for (const name of classes) {
        original.classes.add(name);
        link.classList.remove(name);
      }
      if (aria) {
        original.aria = aria;
        link.removeAttribute('aria-current');
      }
    }
  }
  let sampledTab;
  function copyTabAccent(link) {
    if (!link || sampledTab === link) return;
    sampledTab = link;
    requestAnimationFrame(() => {
      if (!link.isConnected || !isFeed() || sampledTab !== link) return;
      const tab = getComputedStyle(link);
      const markerStyles = ['::after','::before'].map((part) => getComputedStyle(link,part))
        .filter((style) => style.display !== 'none' && style.content !== 'none' && style.content !== 'normal');
      const candidates = markerStyles.flatMap((style) => [style.backgroundColor,style.borderBottomColor])
        .concat(tab.borderBottomColor,tab.textDecorationColor,tab.color);
      const yellow = candidates.find((color) => {
        const match = /^rgba?\(([\d.,/ %]+)\)$/.exec(color || '');
        if (!match) return false;
        const [r,g,b,a=1] = match[1].trim().split(/[\s,/]+/).map((value,i)=>
          value.endsWith('%') ? Number(value.slice(0,-1)) * (i===3 ? .01 : 2.55) : Number(value));
        if (a < .99 || r < 170 || g < 110 || r < g * .9 || g < r * .55 || g - b <= 28) return false;
        const linear = (n) => n <= 10 ? n / 3294.6 : ((n / 255 + .055) / 1.055) ** 2.4;
        const luminance = .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
        return luminance >= .21; // At least 4.5:1 against the fixed dark label.
      });
      if (yellow) more.style.setProperty('--abd-accent',yellow);
      else more.style.removeProperty('--abd-accent');
    });
  }
  function sync() {
    const nav = document.querySelector(navSelector);
    const active = isFeed();
    applyTheme();
    if (nav && !nav.querySelector('#abook-discussions-link')) {
      const links = [...nav.querySelectorAll('a,button')];
      const random = links.find((link) => /^random(?: book| post)?$/i.test(link.textContent.trim()) ||
        (link.getAttribute('href') || '').split('?')[0].replace(/\/$/, '') === '/random');
      const recent = links.find((link) => /^recent$/i.test(link.textContent.trim()));
      const link = el('a', 'Discussions');
      link.id = 'abook-discussions-link';
      link.href = route;
      link.className = 'abook-nav-btn';
      if (random) {
        random.classList.add('abd-hide-random');
        random.after(link);
      } else if (recent) recent.after(link);
      else nav.append(link);
    }
    const navLink = nav?.querySelector('#abook-discussions-link');
    if (navLink && navLink.classList.contains('active') !== active) navLink.classList.toggle('active', active);
    if (active && navLink && navLink.getAttribute('aria-current') !== 'page') navLink.setAttribute('aria-current', 'page');
    else if (!active && navLink?.hasAttribute('aria-current')) navLink.removeAttribute('aria-current');
    syncTabs(nav, active, navLink);
    if (navLink) {
      paintBadge(navLink);
      if (!Number.isFinite(badgeCheckedAt) || readSession().id !== badgeAccount) checkBadge();
    }
    if (active) copyTabAccent(navLink);
    else sampledTab = undefined;
    if (!active) {
      hiddenHost?.classList.remove('abd-native');
      hiddenHost = null;
      if (panel.isConnected) panel.remove();
      if (opened) {
        opened = false;
        cancelRequests();
      }
      return;
    }
    // The forum can remove and rebuild its navigation without leaving this page.
    // Keep the feed (and its requests) alive through that intermediate redraw.
    if (!nav) return;
    const host = ['#content','#main-content','.IndexPage-results'].map((selector)=>document.querySelector(selector))
      .find((candidate)=>candidate?.parentElement && !candidate.contains(nav));
    if (!host) return;
    if (hiddenHost !== host) {
      hiddenHost?.classList.remove('abd-native');
      hiddenHost = host;
      hiddenHost.classList.add('abd-native');
    }
    if (!panel.isConnected || panel.nextElementSibling !== host) host.before(panel);
    if (!opened) {
      opened = true;
      load(true);
    }
  }
  const queue = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => { scheduled = false; sync(); navObserver?.takeRecords(); });
  };
  new MutationObserver(queue).observe(document, {childList:true, subtree:true});
  window.addEventListener('popstate', queue);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) badgeController?.abort();
    else checkBadge();
  });
  setInterval(checkBadge, badgeInterval);
  sync();
  navObserver?.takeRecords();
})();


