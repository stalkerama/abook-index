// ==UserScript==
// @name         ABook Old Style Subject
// @namespace    https://abook.link/
// @version      1.0.3
// @description  Restore the original subject in the visible discussion heading.
// @match        https://abook.link/*
// @run-at       document-idle
// @grant        none
// @updateURL    https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-old-style-subject.user.js
// @downloadURL  https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-old-style-subject.user.js
// ==/UserScript==

(() => {
    'use strict';

    // Leave blank to match the forum's smaller metadata font, or use e.g. '14px'.
    const SUBJECT_FONT_SIZE = '';
    const hiddenClass = 'abook-old-subject-hide-metadata';
    const applied = new WeakMap();
    const style = document.createElement('style');
    style.textContent = '.DiscussionHero .item-abookPostLine.' + hiddenClass + ' { display: none !important; }';
    document.head.append(style);

    function restoreSubject() {
        if (!/^\/d\/\d+(?:-|\/|$)/.test(location.pathname)) return;
        const heading = document.querySelector('.DiscussionHero h1.DiscussionHero-title');
        const line = heading?.closest('.DiscussionHero')?.querySelector('.item-abookPostLine');
        if (!line) return;

        const subject = document.title.replace(/\s+-\s+abook\.link\s*$/i, '').trim();
        const title = heading.textContent.trim();
        const previous = applied.get(line);
        if (previous?.heading === heading && previous.path === location.pathname &&
            previous.subject === subject && title === subject) return;
        if (previous) {
            line.classList.remove(hiddenClass);
            previous.heading.style.fontSize = previous.fontSize;
            applied.delete(line);
        }
        if (!title || subject === title) return;

        // Flarum can briefly show the previous browser title on in-app navigation.
        // Match the current post's title, author and year before using it.
        const [author, ...metadata] = line.textContent.trim().split(/\s*�\s*/);
        const prefix = author + ' - ';
        if (!author || !subject.startsWith(prefix)) return;
        const year = metadata.find(value => /^\d{4}$/.test(value));
        const book = year && !title.endsWith(' (' + year + ')') ? title + ' (' + year + ')' : title;
        const rest = subject.slice(prefix.length);
        const series = metadata.find(value => /\s+#\s*\d/.test(value));
        if (series) {
            const fields = series.match(/^(.*?)\s+#\s*(\d+(?:\.\d+)*)(.*)$/);
            if (!fields || !rest.endsWith(' - ' + book)) return;
            const label = rest.slice(0, -(book.length + 3));
            const expected = fields[1].trim() + ' ';
            if (!label.startsWith(expected)) return;
            const actual = label.slice(expected.length).match(/^(?:Book\s+|#\s*)?(\d+(?:\.\d+)*)(.*)$/i);
            if (!actual || actual[1].split('.').map(Number).join('.') !== fields[2].split('.').map(Number).join('.') ||
                actual[2].trim() !== fields[3].trim()) return;
        } else if (rest !== book) {
            return;
        }

        const smaller = line.querySelector('.abook-post-line') || line;
        const fontSize = SUBJECT_FONT_SIZE || getComputedStyle(smaller).fontSize;
        applied.set(line, { heading, path: location.pathname, subject, fontSize: heading.style.fontSize });
        heading.style.fontSize = fontSize;
        heading.textContent = subject;
        line.classList.add(hiddenClass);
    }

    new MutationObserver(restoreSubject).observe(document.documentElement, {
        childList: true, subtree: true, characterData: true
    });
    restoreSubject();
})();
