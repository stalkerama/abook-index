// ==UserScript==
// @name         Abook Discussion Board Colors
// @version      3.0.3
// @description  Color-codes discussion board links on abook.link. By Danneauxs
// @author       Danneauxs
// @match        https://abook.link/*
// @run-at       document-idle
// @grant        GM_addStyle
// @updateURL    https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-discussion-board-colors.user.js
// @downloadURL  https://raw.githubusercontent.com/stalkerama/abook-index/main/scripts/abook-discussion-board-colors.user.js
// ==/UserScript==

(() => {
    const colors = {

    // SITE INFORMATION
    "Announcements": "#FFD700",
    "Help and Information": "#87CEEB",
    "Introductions": "#98FB98",

    // BOOK POSTS
    "Action & Adventure": "#FFA500",
    "Drama": "#9370DB",
    "Fantasy / Paranormal / Urban Fantasy": "#BB86FC",
    "Crime / Mystery / Thriller": "#FF8040",
    "Horror": "#DC143C",
    "Science Fiction": "#00BFFF",
    "Steampunk / Dystopian / Post Apocalyptic": "#B8860B",
    "General Fiction": "#90EE90",
    "Historical Fiction": "#DAA520",
    "Kids / Children": "#ADFF2F",
    "Humor / Comedy": "#FFFF00",
    "Pseudoscience/Metaphysical/Conspiracy/Unexplained": "#F08080",
    "Non-Fiction": "#40E0D0",
    "Classics": "#F5DEB3",
    "Romance": "#FF69B4",
    "Chick Lit": "#DDA0DD",
    "Erotic": "#DB7093",
    "Foreign": "#7FFFD4",
    "Westerns": "#CD853F",
    "Other Stuff": "#B0C4DE",
    "Series/Collections": "#6495ED",

    // REVIEWS / REQUESTS / MISC
    "Reviews & Recommendations": "#EE82EE",
    "Requests": "#FFFFFF",
    "Software / Hardware": "#00CED1",
    "Off Topic": "#FF5555",
    "Test Area": "#808080"
};

function applyColors() {
    const isHome = ["/", "/tags", "/tags/"]
        .includes(location.pathname);

    document.querySelectorAll(
        'a[href^="/t/"]:not(.abook-row-link)'
    ).forEach(link => {
        const color = colors[link.textContent.trim()];

        if (color && !isHome && !link.closest('nav.abook-nav')) {
            link.style.setProperty("color", color, "important");
            link.style.setProperty("font-weight", "bold", "important");
            link.dataset.customBoardColor = "true";
        } else if (link.dataset.customBoardColor) {
            link.style.removeProperty("color");
            link.style.removeProperty("font-weight");
            delete link.dataset.customBoardColor;
        }
    });
}

const observer = new MutationObserver(applyColors);

observer.observe(document.body, {
    childList: true,
    subtree: true
});

applyColors();
})();
// ==/UserScript==

GM_addStyle(`
    a[href="/t/off-topic-25"]:not(.abook-row-link):not(nav.abook-nav a) {
        color: #ff6666 !important;
        font-weight: bold;
    }
`);
