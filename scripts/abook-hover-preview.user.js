// ==UserScript==
// @name         ABook Hover Preview
// @namespace    abook.link
// @version      1.0.1.12.06.26.1
// @description  Preview book covers and descriptions by hovering over discussion links. By Danneauxs.
// @match        https://abook.link/*
// @run-at       document-idle
// @grant        none
// @author       Danneauxs
// @updateURL    https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-hover-preview.user.js
// @downloadURL  https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-hover-preview.user.js
// ==/UserScript==

(() => {
    'use strict';

const DELAY = 500;
const cache = new Map();

let active = null;
let timer;
let generation = 0;

const popup = document.createElement('div');

Object.assign(popup.style, {
    position: 'fixed',
    zIndex: '2147483647',
    display: 'none',
    width: '700px',
    maxWidth: 'calc(100vw - 24px)',
    maxHeight: 'calc(100vh - 24px)',
    overflow: 'auto',
    boxSizing: 'border-box',
    padding: '16px',
    gap: '16px',
    background: '#172129',
    color: '#eef3f7',
    border: '1px solid #526575',
    borderRadius: '8px',
    boxShadow: '0 8px 28px #0008',
    font: '14px/1.55 sans-serif',
    pointerEvents: 'none',
    alignItems: 'flex-start'
});

document.body.append(popup);

function extract(html, url) {

    const doc = new DOMParser()
        .parseFromString(html, 'text/html');

    const fallback = doc.querySelector(
        'noscript#flarum-content'
    );

    const body =
        fallback?.querySelector('.Post-body') ||
        (fallback && new DOMParser()
            .parseFromString(
                fallback.textContent, 'text/html'
            ).querySelector('.Post-body')) ||
        doc.querySelector('.Post-body');

    if (!body) {
        throw new Error('Post content unavailable');
    }

    const img = body.querySelector('img[src]');

    let cover = '';

    if (img) {
        const u = new URL(
            img.getAttribute('src'), url
        );

        if (['https:', 'http:'].includes(u.protocol)) {
            cover = u.href;
        }
    }

    const heading = [...body.querySelectorAll(
        'strong, b, h1, h2, h3, h4, p'
    )].find(el =>
        /^(?:book\s+)?description\s*[:=\s\u200b]*$/i
            .test(el.textContent.trim())
    );

    const parts = [];

    if (heading) {

        const start = heading.closest('p') || heading;

        for (
            let el = start.nextSibling;
            el;
            el = el.nextSibling
        ) {

            if (
                el.nodeType === 1 &&
                (
                    el.matches(
                        '.bbcode-hide-content, .abook-gate, hr'
                    ) ||
                    el.querySelector(
                        '.bbcode-hide-content, .abook-gate'
                    )
                )
            ) break;

            const text = (el.textContent || '')
                .replace(/\u200b/g, '')
                .trim();

            if (
                /^(?:audible link|file information|general information|note:|search:|password:|hidden until thanked)/i
                    .test(text)
            ) break;

            if (text && !/^=+$/.test(text)) {
                parts.push(text);
            }
        }
    }

    if (parts.length === 0 && heading?.parentElement?.matches('p')) {
const paragraph = heading.parentElement;
const content = doc.createRange();
content.selectNodeContents(paragraph);
content.setStartAfter(heading);

const remainder = content.cloneContents();

if (!remainder.querySelector('.bbcode-hide-content, .abook-gate, hr')) {
    remainder.querySelectorAll('br').forEach(br => {
        br.replaceWith(doc.createTextNode('\n'));
    });

    const lines = remainder.textContent
        .replace(/\u200b/g, '')
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean);

    if (/^=+$/.test(lines[0] || '')) {
        for (const line of lines.slice(1)) {
            if (/^(?:audible link|file information|general information|note:|search:|password:|hidden until thanked)/i.test(line)) {
                break;
            }
            if (!/^=+$/.test(line)) parts.push(line);
        }
    }
}
}

    return {
        cover,
        description: parts.join('\n\n')
    };
}

function load(url) {

    if (!cache.has(url)) {

        const request = fetch(url, {
            credentials: 'same-origin'
        })
        .then(r => {
            if (!r.ok) {
                throw new Error(`HTTP ${r.status}`);
            }

            return r.text();
        })
        .then(html => extract(html, url))
        .catch(err => {
            cache.delete(url);
            throw err;
        });

        cache.set(url, request);
    }

    return cache.get(url);
}

function position() {

    if (!active) return;

    const r = active.getBoundingClientRect();
    const w = popup.offsetWidth;
    const h = popup.offsetHeight;

    popup.style.left = `${Math.max(
        12,
        Math.min(r.left, innerWidth - w - 12)
    )}px`;

    const below = r.bottom + 8;

    popup.style.top = `${
        below + h <= innerHeight - 12
            ? below
            : Math.max(12, r.top - h - 8)
    }px`;
}

function hide() {

    clearTimeout(timer);
    generation++;
    active = null;

    popup.style.display = 'none';
}

function discussionLink(target) {

    const a = target instanceof Element &&
        target.closest('a[href]');

    if (!a) return null;

    const u = new URL(a.href, location.href);

    if (
        u.origin !== location.origin ||
        !/^\/d\/\d+(?:-[^/]+)?\/?$/.test(u.pathname)
    ) return null;

    // Only activate on forum listings.
    if (/^\/d\/\d+/.test(location.pathname)) {
        return null;
    }

    return a;
}

document.addEventListener('pointerover', e => {

    const a = discussionLink(e.target);

    if (!a || a === active) return;

    hide();

    active = a;

    const id = generation;
    const url = new URL(a.href);

    url.hash = '';
    url.search = '';

    timer = setTimeout(async () => {

        if (generation !== id) return;

        popup.textContent = 'Loading book preview...';
        popup.style.display = 'flex';

        position();

        try {

            const data = await load(url.href);

            if (
                generation !== id ||
                !active?.isConnected
            ) return;

            popup.replaceChildren();

            if (data.cover) {

                const img = document.createElement('img');

                img.alt = 'Book cover';

                Object.assign(img.style, {
                    width: '180px',
                    maxWidth: '30%',
                    height: 'auto',
                    flexShrink: '0',
                    objectFit: 'contain'
                });

                img.onload = () => {
                    if (generation === id) position();
                };

                img.onerror = () => {
                    img.remove();
                    if (generation === id) position();
                };

                img.src = data.cover;

                popup.append(img);
            }

            const text = document.createElement('div');

            text.style.whiteSpace = 'pre-wrap';
            text.style.minWidth = '0';
            text.style.overflowWrap = 'anywhere';

            text.textContent = data.description ||
                'No book description found.';

            popup.append(text);

            position();

        } catch (err) {

            if (generation !== id) return;

            popup.textContent =
                'Book preview unavailable.';

            position();

            console.error('ABook Hover Preview:', err);
        }

    }, DELAY);
});

document.addEventListener('pointerout', e => {

    if (
        active &&
        active.contains(e.target) &&
        !active.contains(e.relatedTarget)
    ) hide();
});

document.addEventListener('scroll', hide, true);
document.addEventListener('click', hide, true);

window.addEventListener('resize', hide);
window.addEventListener('blur', hide);

})();
