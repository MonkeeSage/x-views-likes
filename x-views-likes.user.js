// ==UserScript==
// @name         X.com Restore Views and Add Likes Link
// @namespace    https://github.com/MonkeeSage/x-views-likes
// @version      2.0.1
// @description  Restores the native Views (/analytics) link on X.com posts and adds a "Likes" link to the right of it. Handles both feed and status-page metadata row alignment.
// @author       MonkeeSage
// @homepageURL  https://github.com/MonkeeSage/x-views-likes
// @supportURL   https://github.com/MonkeeSage/x-views-likes/issues
// @updateURL    https://raw.githubusercontent.com/MonkeeSage/x-views-likes/main/x-views-likes.user.js
// @downloadURL  https://raw.githubusercontent.com/MonkeeSage/x-views-likes/main/x-views-likes.user.js
// @match        https://x.com/*
// @match        https://twitter.com/*
// @grant        none
// @run-at       document-start
// @license      MIT
// ==/UserScript==

// The Views restoration is adapted from the "native" mode of Yupi's X Helper:
// https://github.com/liyupi/yupi-x-helper
// Copyright (c) 2026 liyupi (程序员鱼皮), MIT License

(function () {
    'use strict';

    const VIEWS_SWITCH = 'responsive_web_grok_replaces_view_count_enabled';
    const PROCESSED_ATTR = 'data-likes-link-added';
    const LIKES_LINK_ATTR = 'data-is-likes-link';
    const VIEWS_ICON_PATH = 'M8.75 21V3h2v18h-2zM18 21V8.5h2V21h-2zM4 21l.004-10h2L6 21H4zm9.248 0v-7h2v7h-2z';

    let viewsRestored = false;

    // X replaces the Views link with a Grok button when this feature switch is
    // on. Turning it off before X boots makes X render its own Views link.
    function disableViewsSwitch(state) {
        const switches = state?.featureSwitch;
        if (!switches) return;
        for (const config of [switches.user?.config, switches.defaultConfig]) {
            if (!config) continue;
            config[VIEWS_SWITCH] = { ...config[VIEWS_SWITCH], value: false };
            viewsRestored = true;
        }
        // X periodically refetches its switches while the page is open, which
        // replaces user.config and undoes the change above. customOverrides is
        // left alone by that refetch and takes precedence over user.config.
        // Unlike the configs, it maps names to bare values.
        switches.customOverrides = { ...switches.customOverrides, [VIEWS_SWITCH]: false };
    }

    // X reads its feature switches from window.__INITIAL_STATE__ at startup, so
    // patch that object as soon as the page assigns it.
    function restoreViews() {
        let state = window.__INITIAL_STATE__;
        if (state) {
            disableViewsSwitch(state);
            return;
        }
        Object.defineProperty(window, '__INITIAL_STATE__', {
            configurable: true,
            enumerable: true,
            get: () => state,
            set(value) {
                disableViewsSwitch(value);
                state = value;
            }
        });
    }

    function isStatusPage() {
        return /\/status\/\d+/.test(location.pathname);
    }

    function getLikesUrlFromAnalytics(analyticsLink) {
        let href = analyticsLink.getAttribute('href') || analyticsLink.href || '';
        if (!href) return null;
        href = href.replace(/\/+$/, '');
        if (href.endsWith('/analytics')) {
            return href.replace(/\/analytics$/, '/likes');
        }
        return null;
    }

    function getPostStatusUrl(element) {
        const article = element.closest('article[data-testid="tweet"]') || element.closest('article');
        if (!article) {
            // On status page the main post may not be wrapped the same way
            const path = location.pathname.replace(/\/+$/, '');
            if (/\/status\/\d+$/.test(path)) return path + '/likes';
            return null;
        }
        const statusLink = article.querySelector('a[href*="/status/"]');
        if (!statusLink) return null;
        let href = (statusLink.getAttribute('href') || '').split('?')[0].replace(/\/+$/, '');
        if (/\/status\/\d+$/.test(href)) return href + '/likes';
        return null;
    }

    function styleInlineMetadata(link, referenceElement) {
        // Status-page metadata row is plain inline text
        link.style.color = 'inherit';
        link.style.textDecoration = 'none';
        link.style.cursor = 'pointer';
        link.style.display = 'inline';
        link.style.marginLeft = '4px';
        link.style.verticalAlign = 'baseline';

        if (referenceElement) {
            const computed = window.getComputedStyle(referenceElement);
            link.style.color = computed.color;
            link.style.fontSize = computed.fontSize;
            link.style.fontWeight = computed.fontWeight;
            link.style.fontFamily = computed.fontFamily;
            link.style.lineHeight = computed.lineHeight;
        }
    }

    function styleActionBar(link, referenceElement) {
        link.style.color = 'inherit';
        link.style.textDecoration = 'none';
        link.style.cursor = 'pointer';
        link.style.marginLeft = '2px';
        link.style.display = 'inline-flex';
        link.style.alignItems = 'center';
        link.style.padding = '0px';

        if (referenceElement) {
            const computed = window.getComputedStyle(referenceElement);
            link.style.color = computed.color;
            link.style.fontSize = computed.fontSize;
            link.style.fontWeight = computed.fontWeight;
            link.style.fontFamily = computed.fontFamily;
            link.style.lineHeight = computed.lineHeight;
        }
    }

    function createLikesLink(likesUrl, referenceElement, isMetadata) {
        const likesLink = document.createElement('a');
        likesLink.href = likesUrl;
        likesLink.textContent = 'Likes';
        likesLink.setAttribute('role', 'link');
        likesLink.setAttribute(LIKES_LINK_ATTR, 'true');
        likesLink.setAttribute(PROCESSED_ATTR, 'true');

        if (isMetadata) {
            styleInlineMetadata(likesLink, referenceElement);
        } else {
            styleActionBar(likesLink, referenceElement);
        }
        return likesLink;
    }

    function addLikesNextToAnalytics(analyticsLink) {
        if (analyticsLink.hasAttribute(PROCESSED_ATTR)) return;
        if (analyticsLink.getAttribute('role') === 'menuitem') return;

        const href = analyticsLink.getAttribute('href') || '';
        if (!href.includes('/status/')) return;

        const likesUrl = getLikesUrlFromAnalytics(analyticsLink) || getPostStatusUrl(analyticsLink);
        if (!likesUrl) return;

        // Detect whether this analytics link is in the status-page metadata row
        // (inline with the timestamp) vs the action bar
        const isMetadataRow = isStatusPage() &&
            !analyticsLink.closest('[role="group"]') &&
            (analyticsLink.closest('div') && analyticsLink.closest('div').querySelector('time'));

        if (isMetadataRow) {
            // Status page metadata row: insert a clean inline link
            const likesLink = createLikesLink(likesUrl, analyticsLink, true);
            if (analyticsLink.parentNode) {
                analyticsLink.parentNode.insertBefore(likesLink, analyticsLink.nextSibling);
                analyticsLink.setAttribute(PROCESSED_ATTR, 'true');
            }
        } else {
            // Feed / action bar: clone for best structural match
            const likesLink = analyticsLink.cloneNode(true);
            likesLink.href = likesUrl;
            likesLink.setAttribute('role', 'link');
            likesLink.setAttribute(PROCESSED_ATTR, 'true');
            likesLink.setAttribute(LIKES_LINK_ATTR, 'true');
            likesLink.removeAttribute('aria-label');

            const textNodes = [];
            const walker = document.createTreeWalker(likesLink, NodeFilter.SHOW_TEXT, null, false);
            let node;
            while ((node = walker.nextNode())) {
                if (node.textContent.trim()) textNodes.push(node);
            }
            if (textNodes.length > 0) {
                textNodes[textNodes.length - 1].textContent = 'Likes';
            } else {
                likesLink.textContent = 'Likes';
            }

            likesLink.querySelectorAll('span').forEach(span => {
                if (/^\s*[\d.,]+[KkMmBb]?\s*$/.test(span.textContent)) {
                    span.textContent = '';
                }
            });

            styleActionBar(likesLink, analyticsLink);

            if (analyticsLink.parentNode) {
                analyticsLink.parentNode.insertBefore(likesLink, analyticsLink.nextSibling);
                analyticsLink.setAttribute(PROCESSED_ATTR, 'true');
            }
        }
    }

    function handleZeroViewsCase() {
        const icons = document.querySelectorAll(`svg path[d="${VIEWS_ICON_PATH}"]`);
        icons.forEach(path => {
            const svg = path.closest('svg');
            if (!svg) return;
            const container = svg.closest('div, a, button') || svg.parentElement;
            if (!container) return;
            if (container.parentElement && container.parentElement.querySelector(`[${LIKES_LINK_ATTR}]`)) return;
            if (container.closest(`[${PROCESSED_ATTR}]`)) return;

            const likesUrl = getPostStatusUrl(container);
            if (!likesUrl) return;

            const actionGroup = container.closest('[role="group"]') || container.parentElement;
            const reference = actionGroup
                ? (actionGroup.querySelector('a, button') || container)
                : container;

            const likesLink = createLikesLink(likesUrl, reference, false);
            if (container.parentNode) {
                container.parentNode.insertBefore(likesLink, container.nextSibling);
                container.setAttribute(PROCESSED_ATTR, 'true');
            }
        });
    }

    function processAll() {
        document.querySelectorAll('a[href$="/analytics"], a[href*="/analytics"]').forEach(link => {
            addLikesNextToAnalytics(link);
        });
        handleZeroViewsCase();
    }

    // Likes links are only ever placed next to a rendered Views link (or icon),
    // so Views always comes first; the observer catches posts as X renders them.
    function startLikes() {
        processAll();

        const observer = new MutationObserver(mutations => {
            let shouldProcess = false;
            for (const mutation of mutations) {
                if (mutation.addedNodes.length > 0) {
                    shouldProcess = true;
                    break;
                }
            }
            if (shouldProcess) {
                clearTimeout(observer._timeout);
                observer._timeout = setTimeout(processAll, 150);
            }
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true
        });

        let lastUrl = location.href;
        const urlObserver = new MutationObserver(() => {
            if (location.href !== lastUrl) {
                lastUrl = location.href;
                setTimeout(processAll, 300);
            }
        });
        urlObserver.observe(document.querySelector('title') || document.head, {
            childList: true,
            subtree: true
        });

        console.log(`[X Views & Likes] v2.0.1 loaded. Views switch ${viewsRestored ? 'applied' : 'not found'}.`);
    }

    // Must run at document-start, before X boots
    restoreViews();

    // The likes code needs document.body
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startLikes, { once: true });
    } else {
        startLikes();
    }
})();
