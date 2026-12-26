// ==UserScript==
// @name         ABook Board View Switcher
// @namespace    https://abook.link/
// @version      1.3.0.12.06.26.1
// @description  List, Carousel and Gallery views for audiobook boards. By Danneauxs
// @match        https://abook.link/*
// @run-at       document-idle
// @grant        none
// @author       Danneauxs
// @updateURL    https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-board-view-switcher.user.js
// @downloadURL  https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-board-view-switcher.user.js
// ==/UserScript==

(() => {
    'use strict';

    const PER_SLIDE = 5;
    const MAX_REQUESTS = 5;
    const REQUEST_TIMEOUT_MS = 15_000;
    const BATCH_TIMEOUT_MS = 8_000;
    const COVER_TTL_MS = 7 * 24 * 60 * 60 * 1000;
    const MAX_SAVED_COVERS = 500;
    const STORAGE_KEY = 'abook-board-view';
    const COVER_STORAGE_KEY = 'abook-cover-urls-v1';
    const BOOK_LINK = 'a.abook-row-link.name[href^="/d/"]';

    const pendingCovers = new Map();
    const savedCovers = readSavedCovers();
    const queue = [];

    let mode = localStorage.getItem(STORAGE_KEY) || 'list';
    let page = 0;
    let books = [];
    let panel = null;
    let toolbar = null;
    let original = null;
    let signature = '';
    let running = 0;
    let lazyObserver;
    let refreshTimer;
    let boardBatch;

    const style = document.createElement('style');
    style.textContent = `
        .abv-toolbar {
            display: flex !important;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
            padding: 12px 0;
            width: 100% !important;
            box-sizing: border-box;
            grid-column: 1 / -1;
        }

        .abv-toolbar button,
        .abv-nav {
            background: #182129;
            color: #eef3f7;
            border: 1px solid #34434f;
            border-radius: 5px;
            padding: 8px 14px;
            cursor: pointer;
            white-space: nowrap;
        }

        .abv-toolbar button.active {
            background: #e6b85c;
            color: #11171d;
        }

        .abv-panel {
            padding: 16px;
            background: #172129;
            border: 1px solid #293845;
            border-radius: 8px;
            margin-bottom: 16px;
            width: 100% !important;
            min-width: 0 !important;
            max-width: none !important;
            box-sizing: border-box !important;
            grid-column: 1 / -1;
        }

        .abv-grid {
            display: grid !important;
            gap: 18px;
            align-items: start;
            width: 100% !important;
            min-width: 0 !important;
            box-sizing: border-box;
        }

        .abv-gallery {
            grid-template-columns:
                repeat(auto-fill, minmax(175px, 1fr)) !important;
        }

        .abv-carousel {
            grid-template-columns: repeat(5, minmax(0, 1fr)) !important;
        }

        .abv-stage {
            display: grid !important;
            grid-template-columns: 40px minmax(0, 1fr) 40px !important;
            gap: 12px;
            align-items: center;
            width: 100% !important;
            min-width: 0 !important;
        }

        .abv-tile {
            display: block !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: none !important;
            color: inherit;
            text-decoration: none !important;
            box-sizing: border-box;
        }

        .abv-poster {
            width: 100%;
            aspect-ratio: 1 / 1;
            background: #11171d;
            border: 1px solid #34434f;
            border-radius: 6px;
            overflow: hidden;
            display: flex;
            align-items: center;
            justify-content: center;
            box-sizing: border-box;
        }

        .abv-poster img {
            display: block;
            width: 100% !important;
            height: 100% !important;
            object-fit: contain;
        }

        .abv-placeholder {
            color: #8293a0;
            font-size: 13px;
            text-align: center;
        }

        .abv-title {
            margin-top: 9px;
            font-size: 15px;
            font-weight: 600;
            line-height: 1.4;
            overflow-wrap: anywhere;
        }

        .abv-meta {
            color: #98a9b7;
            margin-top: 4px;
            font-size: 13px;
            font-weight: normal;
            line-height: 1.5;
            white-space: normal;
            overflow-wrap: anywhere;
        }

        .abv-tile:hover .abv-title {
            color: #65caff;
        }

        .abv-counter {
            text-align: center;
            color: #98a9b7;
            margin-top: 16px;
            width: 100%;
        }

        .abv-nav {
            padding: 22px 8px;
            font-size: 24px;
        }

        .abv-nav:disabled {
            opacity: .25;
            cursor: default;
        }

        .abv-original-hidden {
            display: none !important;
        }

        @media (max-width: 750px) {
            .abv-gallery {
                grid-template-columns:
                    repeat(auto-fill, minmax(120px, 1fr)) !important;
            }

            .abv-carousel { gap: 8px; }
            .abv-title { font-size: 12px; }
            .abv-meta { font-size: 11px; }
        }
    `;
    document.head.append(style);

    function readSavedCovers() {
        try {
            return new Map(JSON.parse(
                localStorage.getItem(COVER_STORAGE_KEY) || '[]'
            ));
        } catch {
            return new Map();
        }
    }

    function writeSavedCovers() {
        try {
            localStorage.setItem(
                COVER_STORAGE_KEY,
                JSON.stringify([...savedCovers])
            );
        } catch {
            // Cover lookup still works if storage is unavailable or full.
        }
    }

    function rememberCover(url, cover) {
        savedCovers.set(url, {
            cover,
            expires: Date.now() + COVER_TTL_MS
        });

        while (savedCovers.size > MAX_SAVED_COVERS) {
            savedCovers.delete(savedCovers.keys().next().value);
        }
    }

    function findBooks() {
        const seen = new Set();

        return [...document.querySelectorAll(BOOK_LINK)].filter(link => {
            if (seen.has(link.href)) return false;
            seen.add(link.href);
            return true;
        });
    }

    function getMetadata(link) {
        let parent = link.parentElement;

        while (parent && parent !== document.body) {
            if (parent.querySelectorAll(BOOK_LINK).length > 1) break;

            const meta = parent.querySelector('.meta');
            if (meta) return meta.textContent.replace(/\s+/g, ' ').trim();

            parent = parent.parentElement;
        }

        return '';
    }

    function commonParent(links) {
        let parent = links[0].parentElement;

        while (parent && !links.every(link => parent.contains(link))) {
            parent = parent.parentElement;
        }

        return parent;
    }

    function findInsertionHost(element) {
        const table = element.closest('table');
        if (table) return table;

        let host = element;

        while (host.parentElement && host.parentElement !== document.body) {
            const parent = host.parentElement;
            if (parent.id === 'content' || parent.id === 'app') break;

            const display = getComputedStyle(parent).display;
            if (!display.includes('grid') && !display.startsWith('table')) {
                break;
            }

            host = parent;
        }

        return host;
    }

    function findBoardRequest() {
        const entries = performance.getEntriesByType('resource');

        for (let index = entries.length - 1; index >= 0; index--) {
            const url = new URL(entries[index].name);

            if (url.origin === location.origin &&
                url.pathname === '/api/discussions' &&
                url.searchParams.has('filter[tag]')) {
                url.searchParams.set('include', 'firstPost');
                return url;
            }
        }

        return null;
    }

    function getImageUrl(markup, baseUrl) {
        const template = document.createElement('template');
        template.innerHTML = markup;

        const image = template.content.querySelector('img[src]');
        const source = image?.getAttribute('src')?.trim();
        if (!source) return '';

        try {
            const url = new URL(source, baseUrl);
            return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
        } catch {
            return '';
        }
    }

    async function fetchBoardCovers(boardBooks) {
        const requestUrl = findBoardRequest();
        if (!requestUrl) return;

        const response = await fetch(requestUrl, {
            credentials: 'same-origin',
            signal: AbortSignal.timeout(BATCH_TIMEOUT_MS)
        });
        if (!response.ok) return;

        const result = await response.json();
        if (!Array.isArray(result.data) || !Array.isArray(result.included)) {
            return;
        }

        const posts = new Map(
            result.included
                .filter(item => item.type === 'posts')
                .map(item => [String(item.id), item])
        );
        const booksById = new Map(boardBooks.map(book => [book.id, book]));
        let count = 0;

        for (const discussion of result.data) {
            const book = booksById.get(String(discussion.id));
            if (!book) continue;

            const postId = discussion.relationships?.firstPost?.data?.id;
            const html = posts.get(String(postId))?.attributes?.contentHtml;
            if (typeof html !== 'string') continue;

            const cover = getImageUrl(html, book.url);
            if (!cover) continue;

            rememberCover(book.url, cover);
            count++;
        }

        if (count) writeSavedCovers();
        console.debug('ABook batch covers:', count, 'of', boardBooks.length);
    }

    function scheduleRequest(task) {
        return new Promise((resolve, reject) => {
            queue.push({ task, resolve, reject });
            processQueue();
        });
    }

    function processQueue() {
        while (running < MAX_REQUESTS && queue.length) {
            const job = queue.shift();
            running++;

            Promise.resolve()
                .then(job.task)
                .then(job.resolve, job.reject)
                .finally(() => {
                    running--;
                    processQueue();
                });
        }
    }

    async function fetchCover(url) {
        const response = await fetch(url, {
            credentials: 'same-origin',
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const html = await response.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const fallback = doc.querySelector('noscript#flarum-content');

        const body =
            fallback?.querySelector('.Post-body') ||
            (fallback && parser
                .parseFromString(fallback.textContent, 'text/html')
                .querySelector('.Post-body')) ||
            doc.querySelector('.Post-body');

        const railImage = doc.querySelector('.abook-rail-cover img[src]');
        const cover = getImageUrl(
            railImage?.outerHTML || body?.innerHTML || '',
            url
        );

        if (cover) {
            rememberCover(url, cover);
            writeSavedCovers();
        }

        return cover;
    }

    async function getCover(url, batch) {
        const saved = savedCovers.get(url);
        if (saved?.expires > Date.now()) return saved.cover;

        await batch;

        const batched = savedCovers.get(url);
        if (batched?.expires > Date.now()) return batched.cover;

        if (!pendingCovers.has(url)) {
            const request = scheduleRequest(() => fetchCover(url))
                .catch(error => {
                    console.warn('ABook cover:', error);
                    return null;
                })
                .finally(() => {
                    pendingCovers.delete(url);
                });

            pendingCovers.set(url, request);
        }

        return pendingCovers.get(url);
    }

    async function populateCover(poster, book, batch) {
        if (poster.dataset.loading) return;
        poster.dataset.loading = 'true';

        const cover = await getCover(book.url, batch);
        if (!poster.isConnected) return;

        if (!cover) {
            poster.textContent = cover === null
                ? 'Cover lookup failed'
                : 'No cover available';
            return;
        }

        const img = document.createElement('img');
        img.alt = book.title;
        img.referrerPolicy = 'no-referrer';

        img.onerror = () => {
            if (savedCovers.get(book.url)?.cover === cover) {
                savedCovers.delete(book.url);
                writeSavedCovers();
            }

            poster.textContent = 'Cover unavailable';
        };

        img.src = cover;
        poster.replaceChildren(img);
    }

    function createTile(book, batch) {
        const tile = document.createElement('a');
        tile.className = 'abv-tile';
        tile.href = book.url;

        const poster = document.createElement('div');
        poster.className = 'abv-poster';

        const placeholder = document.createElement('span');
        placeholder.className = 'abv-placeholder';
        placeholder.textContent = 'Loading cover...';
        poster.append(placeholder);

        const title = document.createElement('div');
        title.className = 'abv-title';
        title.textContent = book.title;
        tile.append(poster, title);

        if (book.meta) {
            const meta = document.createElement('div');
            meta.className = 'abv-meta';
            meta.textContent = book.meta;
            tile.append(meta);
        }

        if (mode === 'gallery') {
            poster._abvBook = book;
            lazyObserver.observe(poster);
        } else {
            populateCover(poster, book, batch);
        }

        return tile;
    }

    function makeArrow(text, disabled, action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'abv-nav';
        button.textContent = text;
        button.disabled = disabled;
        button.addEventListener('click', action);
        return button;
    }

    function render() {
        if (!panel || !original) return;

        lazyObserver?.disconnect();
        panel.replaceChildren();

        original.classList.toggle('abv-original-hidden', mode !== 'list');
        panel.style.display = mode === 'list' ? 'none' : 'block';

        toolbar.querySelectorAll('button').forEach(button => {
            button.classList.toggle('active', button.dataset.mode === mode);
        });

        if (mode === 'list') return;

        if (!boardBatch && books.some(book =>
            !(savedCovers.get(book.url)?.expires > Date.now())
        )) {
            boardBatch = fetchBoardCovers(books).catch(error => {
                console.debug('ABook batch unavailable:', error);
            });
        }
        const batch = boardBatch;

        const grid = document.createElement('div');
        grid.className = 'abv-grid';

        if (mode === 'gallery') {
            grid.classList.add('abv-gallery');

            lazyObserver = new IntersectionObserver((entries, observer) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting || !entry.target.isConnected) {
                        continue;
                    }

                    observer.unobserve(entry.target);
                    populateCover(entry.target, entry.target._abvBook, batch);
                }
            }, { rootMargin: '150px' });

            panel.append(grid);

            for (const book of books) {
                grid.append(createTile(book, batch));
            }
            return;
        }

        grid.classList.add('abv-carousel');

        const total = Math.ceil(books.length / PER_SLIDE);
        page = Math.max(0, Math.min(page, total - 1));

        const stage = document.createElement('div');
        stage.className = 'abv-stage';

        const previous = makeArrow('‹', page === 0, () => {
            page--;
            render();
        });

        const next = makeArrow('›', page >= total - 1, () => {
            page++;
            render();
        });

        stage.append(previous, grid, next);
        panel.append(stage);

        const start = page * PER_SLIDE;
        for (const book of books.slice(start, start + PER_SLIDE)) {
            grid.append(createTile(book, batch));
        }

        const counter = document.createElement('div');
        counter.className = 'abv-counter';
        counter.textContent = `Page ${page + 1} of ${total} · ${books.length} books`;
        panel.append(counter);
    }

    function cleanup() {
        lazyObserver?.disconnect();
        original?.classList.remove('abv-original-hidden');
        toolbar?.remove();
        panel?.remove();

        original = null;
        toolbar = null;
        panel = null;
        signature = '';
        boardBatch = undefined;
    }

    function initialize() {
        if (/^\/d\//.test(location.pathname)) {
            cleanup();
            return;
        }

        const links = findBooks();

        if (links.length < 2) {
            cleanup();
            return;
        }

        const parent = commonParent(links);
        if (!parent || parent === document.body ||
            parent.id === 'content' || parent.id === 'app') {
            return;
        }

        const currentBooks = links.map(link => ({
            id: link.getAttribute('href').match(/^\/d\/(\d+)/)?.[1],
            title: link.textContent.trim(),
            url: link.href,
            meta: getMetadata(link)
        }));

        const currentSignature =
            location.pathname + location.search + '|' +
            currentBooks.map(book => book.url + book.title + book.meta).join('|');

        if (currentSignature === signature &&
            toolbar?.isConnected && parent === original) {
            return;
        }

        cleanup();
        signature = currentSignature;
        original = parent;
        page = 0;
        books = currentBooks;

        toolbar = document.createElement('div');
        toolbar.className = 'abv-toolbar';

        for (const name of ['list', 'carousel', 'gallery']) {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.mode = name;
            button.textContent = name.charAt(0).toUpperCase() + name.slice(1) + ' View';

            button.addEventListener('click', () => {
                mode = name;
                page = 0;
                localStorage.setItem(STORAGE_KEY, mode);
                render();
            });

            toolbar.append(button);
        }

        panel = document.createElement('div');
        panel.className = 'abv-panel';

        findInsertionHost(original).before(toolbar, panel);
        render();
    }

    const observer = new MutationObserver(() => {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(initialize, 200);
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true
    });

    initialize();
})();