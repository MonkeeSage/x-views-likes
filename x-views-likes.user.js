// ==UserScript==
// @name         X.com Restore Views + Add Likes Link
// @namespace    https://github.com/MonkeeSage/x-views-likes
// @version      4.5.0
// @description  Restores Views and adds a Likes link on the new X web client
// @author       MonkeeSage
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    var PROCESSED = 'data-x-views-likes-processed';
    var posts = Object.create(null);

    function patchOldClient() {
        function patch(obj) {
            try {
                if (obj && obj.featureSwitch && typeof obj.featureSwitch.get === 'function') {
                    var orig = obj.featureSwitch.get.bind(obj.featureSwitch);
                    obj.featureSwitch.get = function (key) {
                        if (key === 'responsive_web_grok_replaces_view_count_enabled') return false;
                        return orig(key);
                    };
                }
            } catch (e) { }
        }
        if (window.__INITIAL_STATE__) patch(window.__INITIAL_STATE__);
        var state;
        Object.defineProperty(window, '__INITIAL_STATE__', {
            configurable: true,
            get: function () { return state; },
            set: function (v) { state = v; patch(v); }
        });
    }

    function origin() {
        return location.origin || 'https://x.com';
    }

    function remember(id, username, views) {
        if (!id) return false;
        var rec = posts[id] || (posts[id] = {});
        var changed = false;
        if (username && username !== 'i' && username !== 'intent' && rec.username !== username) {
            rec.username = username;
            changed = true;
        }
        if (views != null && views !== '') {
            var n = parseInt(String(views).replace(/[,\s]/g, ''), 10);
            if (!isNaN(n) && rec.views !== n) {
                rec.views = n;
                changed = true;
            }
        }
        return changed;
    }

    function screenNameFromTweet(tweet) {
        if (!tweet) return null;
        try {
            var user = tweet.core && tweet.core.user_results && tweet.core.user_results.result;
            if (user && user.core && user.core.screen_name) return user.core.screen_name;
            if (user && user.legacy && user.legacy.screen_name) return user.legacy.screen_name;
            if (tweet.user && tweet.user.screen_name) return tweet.user.screen_name;
        } catch (e) { }
        return null;
    }

    function viewsOf(tweet) {
        if (!tweet) return null;
        if (tweet.views && tweet.views.count != null && tweet.views.count !== '') return tweet.views.count;
        var inner = null;
        try {
            inner = (tweet.retweeted_status_result && tweet.retweeted_status_result.result) ||
                (tweet.legacy && tweet.legacy.retweeted_status_result && tweet.legacy.retweeted_status_result.result) ||
                tweet.retweeted_status || null;
        } catch (e) { }
        if (inner && inner.views && inner.views.count != null) return inner.views.count;
        return null;
    }

    function walkValue(node, depth) {
        var changed = false;
        if (!node || typeof node !== 'object' || depth > 40) return false;
        if (node.rest_id && /^\d{6,}$/.test(String(node.rest_id)) && (node.views || node.__typename === 'Tweet' || node.__typename === 'TweetWithVisibilityResults')) {
            var count = viewsOf(node);
            var inner = null;
            try {
                inner = (node.retweeted_status_result && node.retweeted_status_result.result) ||
                    node.retweeted_status || null;
            } catch (e) { }
            if (remember(String(node.rest_id), screenNameFromTweet(node) || screenNameFromTweet(inner), count)) changed = true;
            if (inner && inner.rest_id && remember(String(inner.rest_id), screenNameFromTweet(inner), viewsOf(inner))) changed = true;
        }
        var keys = Object.keys(node);
        for (var i = 0; i < keys.length; i++) {
            var v = node[keys[i]];
            if (v && typeof v === 'object') {
                if (walkValue(v, depth + 1)) changed = true;
            }
        }
        return changed;
    }

    function tryParse(text) {
        if (!text) return null;
        var startObj = text.indexOf('{');
        var startArr = text.indexOf('[');
        var start = startObj;
        if (startArr !== -1 && (start === -1 || startArr < start)) start = startArr;
        if (start === -1) return null;
        try { return JSON.parse(text.slice(start)); } catch (e) { return null; }
    }

    function extractRegex(norm) {
        var changed = false;
        var re = /"views"\s*:\s*\{[^}]*"count"\s*:\s*"(\d+)"/g;
        var m;
        while ((m = re.exec(norm))) {
            var before = norm.slice(Math.max(0, m.index - 25000), m.index);
            var idRe = /"rest_id"\s*:\s*"(\d+)"/g;
            var idMatch;
            var lastId = null;
            var lastIdIndex = -1;
            while ((idMatch = idRe.exec(before))) {
                lastId = idMatch[1];
                lastIdIndex = idMatch.index;
            }
            if (!lastId) continue;
            var region = before.slice(0, lastIdIndex);
            var ur = /(reply_to_user_results|user_results)/g;
            var u;
            var author = null;
            while ((u = ur.exec(region))) {
                if (u[1] === 'reply_to_user_results') continue;
                var chunk = region.slice(u.index, u.index + 800);
                var sm = /"screen_name"\s*:\s*"([^"]+)"/.exec(chunk);
                if (sm) author = sm[1];
            }
            if (remember(lastId, author, m[1])) changed = true;
        }
        return changed;
    }

    function ingestText(text) {
        if (!text || text.indexOf('views') === -1) return false;
        var parsed = tryParse(text);
        if (parsed) return walkValue(parsed, 0);
        var norm = text.indexOf('\\"') !== -1 ? text.replace(/\\"/g, '"') : text;
        parsed = tryParse(norm);
        if (parsed) return walkValue(parsed, 0);
        return extractRegex(norm);
    }

    function hookNetwork() {
        if (typeof window.fetch === 'function') {
            var origFetch = window.fetch;
            window.fetch = function () {
                var p = origFetch.apply(this, arguments);
                return p.then(function (res) {
                    try {
                        res.clone().text().then(function (t) {
                            if (ingestText(t)) schedule();
                        }).catch(function () { });
                    } catch (e) { }
                    return res;
                });
            };
        }

        if (typeof XMLHttpRequest !== 'undefined') {
            var origSend = XMLHttpRequest.prototype.send;
            XMLHttpRequest.prototype.send = function () {
                this.addEventListener('load', function () {
                    try {
                        var t = null;
                        if (!this.responseType || this.responseType === 'text') t = this.responseText;
                        else if (this.responseType === 'json' && this.response) {
                            if (walkValue(this.response, 0)) schedule();
                            return;
                        }
                        if (t && ingestText(t)) schedule();
                    } catch (e) { }
                });
                return origSend.apply(this, arguments);
            };
        }
    }

    function isActionBar(group) {
        if (!group || group.getAttribute('role') !== 'group') return false;
        var label = (group.getAttribute('aria-label') || '').toLowerCase();
        if (label.indexOf('video') !== -1 && label.indexOf('reply') === -1 && label.indexOf('like') === -1) return false;
        if (group.querySelector('[data-engagement-action]')) return true;
        if (/reply|like|view/.test(label) && group.children.length >= 2) return true;
        return false;
    }

    function statusSelector() {
        return 'a[href*="/status/"]:not([href*="/analytics"]):not([data-x-views-likes])';
    }

    function getPostInfo(start) {
        var node = start;
        var username = null;
        var statusId = null;
        var i, href, named, any, link;

        for (i = 0; i < 25 && node; i++) {
            href = node.getAttribute && node.getAttribute('data-href');
            if (href) {
                named = href.match(/\/([^\/]+)\/status\/(\d+)/);
                if (named && named[1] && named[1] !== 'i' && named[1] !== 'intent') {
                    username = named[1];
                    statusId = named[2];
                    break;
                }
                any = href.match(/\/status\/(\d+)/);
                if (any && !statusId) statusId = any[1];
            }

            link = node.querySelector && node.querySelector(statusSelector());
            if (link) {
                href = link.getAttribute('href') || '';
                named = href.match(/\/([^\/]+)\/status\/(\d+)/);
                if (named && named[1] && named[1] !== 'i' && named[1] !== 'intent') {
                    username = named[1];
                    statusId = named[2];
                    break;
                }
                any = href.match(/\/status\/(\d+)/);
                if (any && !statusId) statusId = any[1];
            }

            node = node.parentElement;
        }

        if (!statusId) return null;
        return { username: username, statusId: statusId };
    }

    function formatCount(n) {
        n = Number(n);
        if (!isFinite(n)) return '';
        if (n < 1000) return String(Math.floor(n));
        if (n < 10000) return Math.floor(n).toLocaleString('en-US');
        var units = [{ v: 1e9, s: 'B' }, { v: 1e6, s: 'M' }, { v: 1e3, s: 'K' }];
        var i, val, text;
        for (i = 0; i < units.length; i++) {
            if (n >= units[i].v) {
                val = Math.floor(n / (units[i].v / 10)) / 10;
                text = (val % 1 === 0) ? val.toFixed(0) : val.toFixed(1);
                return text + units[i].s;
            }
        }
        return String(Math.floor(n));
    }

    function exactCount(n) {
        n = Number(n);
        if (!isFinite(n)) return '';
        try { return Math.floor(n).toLocaleString('en-US'); } catch (e) { return String(Math.floor(n)); }
    }

    function harvestObject(obj, depth, into) {
        if (!obj || typeof obj !== 'object' || depth > 5 || into.done) return;
        if (obj.nodeType || obj.memoizedProps || obj.stateNode) return;
        if (obj.views && obj.views.count != null && (obj.rest_id || obj.id_str)) {
            into.tweet = obj;
        }
        if (obj.viewCount != null && into.live == null && (typeof obj.viewCount === 'number' || /^\d+$/.test(String(obj.viewCount)))) {
            into.live = obj.viewCount;
        }
        var keys = Object.keys(obj);
        var i;
        for (i = 0; i < keys.length && i < 40; i++) {
            var v = obj[keys[i]];
            if (v && typeof v === 'object') harvestObject(v, depth + 1, into);
        }
    }

    function fiberOf(el) {
        if (!el) return null;
        var keys, i, k;
        try { keys = Object.keys(el); } catch (e) { return null; }
        for (i = 0; i < keys.length; i++) {
            k = keys[i];
            if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactInternalInstance$') === 0) return el[k];
        }
        return null;
    }

    function propsOf(el) {
        if (!el) return null;
        var keys, i;
        try { keys = Object.keys(el); } catch (e) { return null; }
        for (i = 0; i < keys.length; i++) {
            if (keys[i].indexOf('__reactProps$') === 0) return el[keys[i]];
        }
        return null;
    }

    function readReact(start, statusId) {
        var node = start;
        var i, fiber, steps, bag, id, count, username;
        for (i = 0; i < 16 && node; i++) {
            bag = { tweet: null, live: null, done: false };
            harvestObject(propsOf(node), 0, bag);
            fiber = fiberOf(node);
            for (steps = 0; steps < 18 && fiber; steps++) {
                harvestObject(fiber.memoizedProps, 0, bag);
                harvestObject(fiber.pendingProps, 0, bag);
                if (bag.tweet) break;
                fiber = fiber.return;
            }
            if (bag.tweet) {
                id = String(bag.tweet.rest_id || bag.tweet.id_str || '');
                if (!statusId || id === statusId || !id) {
                    count = bag.live != null ? bag.live : viewsOf(bag.tweet);
                    username = screenNameFromTweet(bag.tweet);
                    if (id) remember(id, username, count);
                    if (!statusId || id === statusId) {
                        return { username: username, views: count };
                    }
                }
            }
            node = node.parentElement;
        }
        return null;
    }

    function readDomAnalytics(start, statusId) {
        var node = start;
        var i, links, j, href, text, fm;
        for (i = 0; i < 12 && node; i++) {
            if (node.querySelectorAll) {
                links = node.querySelectorAll('a[href*="/' + statusId + '/analytics"]');
                for (j = 0; j < links.length; j++) {
                    if (links[j].getAttribute('data-x-views-likes')) continue;
                    href = links[j].getAttribute('href') || links[j].href || '';
                    text = (links[j].textContent || '').replace(/\s+/g, '');
                    fm = text.match(/^(.*?)views$/i);
                    if ((!fm || !fm[1]) && links[j].querySelector) {
                        var first = links[j].querySelector('div, span');
                        if (first && first.textContent && !/views/i.test(first.textContent)) fm = [null, first.textContent.trim()];
                    }
                    return {
                        href: href,
                        formatted: fm && fm[1] ? fm[1].trim() : null
                    };
                }
            }
            node = node.parentElement;
        }
        return null;
    }

    function rawViewsFromLabel(bar) {
        var label = (bar.getAttribute && bar.getAttribute('aria-label')) || '';
        var m = label.match(/([\d,]+)\s+views\b/i);
        return m ? m[1].replace(/,/g, '') : null;
    }

    function styleLink(a) {
        // X's own class for the muted bar buttons, so the color follows the theme.
        a.className = 'text-secondary';
        a.style.cssText = 'display:inline-flex;align-items:center;gap:4px;padding:0 6px;height:20px;border-radius:9999px;text-decoration:none;font-size:13px;font-weight:500;cursor:pointer;user-select:none;white-space:nowrap';
        a.addEventListener('mouseenter', function () { a.style.background = 'rgba(29,155,240,0.12)'; });
        a.addEventListener('mouseleave', function () { a.style.background = ''; });
    }

    function setViewsContent(a, formatted) {
        while (a.firstChild) a.removeChild(a.firstChild);
        if (formatted) {
            var count = document.createElement('span');
            count.setAttribute('data-xvl-count', '1');
            count.textContent = formatted;
            count.style.fontWeight = '700';
            count.style.fontVariantNumeric = 'tabular-nums';
            a.appendChild(count);
        }
        var label = document.createElement('span');
        label.textContent = 'Views';
        a.appendChild(label);
    }

    // The direct child of the bar that holds the like button and its count.
    function likeColumn(bar) {
        var el = bar.querySelector('[data-engagement-action="like"], [data-testid="like"], [data-testid="unlike"]');
        while (el && el.parentElement !== bar) el = el.parentElement;
        return el;
    }

    function placeLink(bar, kind, a) {
        var like = kind === 'views' ? likeColumn(bar) : null;
        if (!like) {
            bar.appendChild(a);
            return;
        }
        // Give Views an equal-width column like the reply, repost and like buttons.
        var column = document.createElement('span');
        column.style.cssText = 'display:flex;align-items:center;flex:1 1 0%;min-width:max-content';
        column.appendChild(a);
        bar.insertBefore(column, like.nextSibling);
    }

    function upsert(bar, kind, href, title, formatted) {
        var a = bar.querySelector('[data-x-views-likes="' + kind + '"]');
        if (!a) {
            a = document.createElement('a');
            a.setAttribute('data-x-views-likes', kind);
            a.target = '_blank';
            a.rel = 'noopener';
            styleLink(a);
            placeLink(bar, kind, a);
        }
        if (href && a.getAttribute('href') !== href) a.setAttribute('href', href);
        if (title && a.title !== title) a.title = title;
        if (kind === 'views') {
            var marker = (formatted || '') + '\nViews';
            if (a.getAttribute('data-xvl-marker') !== marker) {
                a.setAttribute('data-xvl-marker', marker);
                setViewsContent(a, formatted);
            }
            if (formatted) a.setAttribute('aria-label', formatted + ' Views');
            else a.setAttribute('aria-label', 'Views');
        } else if (!a.textContent) {
            a.textContent = 'Likes';
        }
    }

    function absoluteHref(href) {
        if (!href) return href;
        if (href.indexOf('http://') === 0 || href.indexOf('https://') === 0) return href;
        if (href.charAt(0) === '/') return origin() + href;
        return href;
    }

    function analyticsHref(username, statusId, domHref) {
        if (domHref && domHref.indexOf('/' + statusId + '/analytics') !== -1 && domHref.indexOf('/i/status/') === -1) {
            return absoluteHref(domHref);
        }
        if (username) return origin() + '/' + username + '/status/' + statusId + '/analytics';
        return origin() + '/i/status/' + statusId + '/analytics';
    }

    function injectIntoBar(bar, info) {
        var cached = posts[info.statusId] || {};
        var react = readReact(bar, info.statusId);
        var dom = readDomAnalytics(bar, info.statusId);
        var labelViews = rawViewsFromLabel(bar);
        if (labelViews) remember(info.statusId, null, labelViews);

        var username = info.username || cached.username || (react && react.username) || null;
        if (!username) {
            var path = location.pathname.match(/^\/([^\/]+)\/status\/(\d+)/);
            if (path && path[2] === info.statusId && path[1] !== 'i' && path[1] !== 'intent') username = path[1];
        }
        if (username) remember(info.statusId, username, null);

        var raw = cached.views;
        if (raw == null && react && react.views != null) raw = parseInt(String(react.views).replace(/[,\s]/g, ''), 10);
        if (raw == null && labelViews) raw = parseInt(labelViews, 10);
        if (isNaN(raw)) raw = null;

        var formatted = (dom && dom.formatted) || (raw != null ? formatCount(raw) : '');
        var href = analyticsHref(username, info.statusId, dom && dom.href);
        var likesHref = username
            ? origin() + '/' + username + '/status/' + info.statusId + '/likes'
            : origin() + '/i/status/' + info.statusId + '/likes';
        var title = raw != null ? exactCount(raw) + ' views' : 'View analytics';
        var key = (username || '') + '/' + info.statusId + '/' + (raw == null ? '' : raw) + '/' + formatted + '/' + href;

        if (bar.getAttribute(PROCESSED) === key) return;
        bar.setAttribute(PROCESSED, key);

        upsert(bar, 'views', href, title, formatted);
        upsert(bar, 'likes', likesHref, 'See who liked this', null);
    }

    function processAll() {
        scanRoot(document);
        var groups = document.querySelectorAll('[role="group"]');
        var i, group, info;
        for (i = 0; i < groups.length; i++) {
            group = groups[i];
            if (!isActionBar(group)) continue;
            info = getPostInfo(group);
            if (!info) continue;
            injectIntoBar(group, info);
        }
    }

    function scanRoot(root) {
        if (!root) return;
        var list = [];
        if (root.tagName === 'SCRIPT') list = [root];
        else if (root.querySelectorAll) list = root.querySelectorAll('script');
        var i, s, t;
        for (i = 0; i < list.length; i++) {
            s = list[i];
            if (s.__xvlScanned) continue;
            t = s.textContent || '';
            s.__xvlScanned = 1;
            if (t.indexOf('views') !== -1) ingestText(t);
        }
    }

    function schedule() {
        if (window.__xvlTimer) clearTimeout(window.__xvlTimer);
        window.__xvlTimer = setTimeout(processAll, 100);
    }

    patchOldClient();
    hookNetwork();

    function start() {
        processAll();

        var obs = new MutationObserver(function (mutations) {
            var i, j, added, n;
            for (i = 0; i < mutations.length; i++) {
                added = mutations[i].addedNodes;
                if (!added) continue;
                for (j = 0; j < added.length; j++) {
                    n = added[j];
                    if (n && n.nodeType === 1) scanRoot(n);
                }
            }
            schedule();
        });
        obs.observe(document.documentElement, { childList: true, subtree: true });

        var push = history.pushState;
        var replace = history.replaceState;
        history.pushState = function () {
            push.apply(this, arguments);
            setTimeout(processAll, 400);
        };
        history.replaceState = function () {
            replace.apply(this, arguments);
            setTimeout(processAll, 400);
        };
        window.addEventListener('popstate', function () { setTimeout(processAll, 400); });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }

    setTimeout(processAll, 1200);
    setTimeout(processAll, 3500);
})();
