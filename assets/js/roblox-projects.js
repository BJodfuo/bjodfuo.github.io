// Renders /data/roblox-projects.json (refreshed daily by a GitHub Action from Roblox's official
// APIs). Same-origin fetch only; every value is inserted with textContent or as a checked
// attribute, never as HTML. Images come only from Roblox's thumbnail CDN (tr.rbxcdn.com).
(function () {
    'use strict';
    var PAGE = 3;
    var root = document.getElementById('projects');
    var status = document.getElementById('projects-status');
    var more = document.getElementById('projects-more');
    var updated = document.getElementById('projects-updated');
    if (!root) return;

    var nf = new Intl.NumberFormat();
    var df = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
    var IMG = /^https:\/\/tr\.rbxcdn\.com\//;

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }
    function icon(name) {
        var i = el('i', 'bi bi-' + name + ' me-1');
        i.setAttribute('aria-hidden', 'true');
        return i;
    }
    function img(src, alt, className) {
        if (!IMG.test(src || '')) return null;
        var node = el('img', className);
        node.src = src;
        node.alt = alt;
        node.loading = 'lazy';
        node.decoding = 'async';
        return node;
    }
    var date = function (v) { return v ? df.format(new Date(v)) : '—'; };

    function media(game) {
        var box = el('div', 'project-media');
        var shots = (game.screenshots || []).filter(function (s) { return IMG.test(s); });
        if (!shots.length) {
            var empty = el('div', 'no-media');
            empty.appendChild(icon('image'));
            empty.appendChild(document.createTextNode('No screenshots'));
            box.appendChild(empty);
            return box;
        }
        if (shots.length === 1) { box.appendChild(img(shots[0], game.name + ' screenshot')); return box; }

        var id = 'shots-' + game.universeId;
        var carousel = el('div', 'carousel slide');
        carousel.id = id;
        carousel.setAttribute('aria-label', game.name + ' screenshots');
        var inner = el('div', 'carousel-inner');
        shots.forEach(function (s, i) {
            var item = el('div', 'carousel-item' + (i === 0 ? ' active' : ''));
            item.appendChild(img(s, game.name + ' screenshot ' + (i + 1) + ' of ' + shots.length));
            inner.appendChild(item);
        });
        carousel.appendChild(inner);
        [['prev', 'Previous screenshot'], ['next', 'Next screenshot']].forEach(function (d) {
            var b = el('button', 'carousel-control-' + d[0]);
            b.type = 'button';
            b.setAttribute('data-bs-target', '#' + id);
            b.setAttribute('data-bs-slide', d[0]);
            var ic = el('span', 'carousel-control-' + d[0] + '-icon');
            ic.setAttribute('aria-hidden', 'true');
            b.appendChild(ic);
            b.appendChild(el('span', 'visually-hidden', d[1]));
            carousel.appendChild(b);
        });
        box.appendChild(carousel);
        return box;
    }

    function stat(label, iconName, value) {
        var li = el('li');
        var l = el('span', 'label');
        l.appendChild(icon(iconName));
        l.appendChild(document.createTextNode(label));
        li.appendChild(l);
        li.appendChild(el('span', '', value));
        return li;
    }

    function card(game) {
        var article = el('article', 'site-card project-card');
        article.setAttribute('aria-labelledby', 'game-' + game.universeId);

        var head = el('div', 'd-flex justify-content-between align-items-start gap-3 mb-4');
        var title = el('div', 'd-flex align-items-center gap-3');
        var ic = img(game.icon, '', 'avatar-sm');
        if (ic) { ic.width = 64; ic.height = 64; title.appendChild(ic); }
        var t = el('div');
        var h = el('h2', 'h4 fw-bold mb-1', game.name);
        h.id = 'game-' + game.universeId;
        t.appendChild(h);
        var stats = el('div', 'project-stats');
        var live = el('span', 'is-live'); live.appendChild(icon('people-fill')); live.appendChild(document.createTextNode(nf.format(game.playing) + ' playing'));
        var visits = el('span'); visits.appendChild(icon('eye-fill')); visits.appendChild(document.createTextNode(nf.format(game.visits) + ' visits'));
        stats.appendChild(live); stats.appendChild(visits);
        t.appendChild(stats);
        title.appendChild(t);
        head.appendChild(title);
        if (game.playing > 5) head.appendChild(el('span', 'badge rounded-pill badge-popular', 'POPULAR'));
        article.appendChild(head);

        var row = el('div', 'row g-4');
        var left = el('div', 'col-md-7');
        left.appendChild(media(game));
        var desc = el('details', 'project-desc mt-3');
        if ((game.description || '').length < 240) desc.open = true;
        desc.appendChild(el('summary', '', 'Description'));
        desc.appendChild(el('div', 'text mt-2', game.description || 'No description provided.'));
        left.appendChild(desc);

        var right = el('div', 'col-md-5 d-flex flex-column justify-content-between gap-3');
        var info = el('div');
        info.appendChild(el('p', 'eyebrow mb-2', 'Stats'));
        var list = el('ul', 'spec-list');
        var total = game.upVotes + game.downVotes;
        var pct = total ? Math.round((game.upVotes / total) * 100) : null;
        var rating = stat('Rating', 'bar-chart', pct === null ? 'N/A' : pct + '%');
        if (pct !== null) {
            rating.classList.add('flex-wrap');
            var bar = el('div', 'rating-bar w-100');
            bar.setAttribute('role', 'img');
            bar.setAttribute('aria-label', nf.format(game.upVotes) + ' likes, ' + nf.format(game.downVotes) + ' dislikes');
            var up = el('span', 'up'); up.style.width = pct + '%';
            var down = el('span', 'down'); down.style.width = (100 - pct) + '%';
            bar.appendChild(up); bar.appendChild(down);
            rating.appendChild(bar);
        }
        list.appendChild(rating);
        list.appendChild(stat('Favorites', 'star', nf.format(game.favorites)));
        list.appendChild(stat('Created', 'calendar-date', date(game.created)));
        list.appendChild(stat('Updated', 'clock', date(game.updated)));
        info.appendChild(list);
        right.appendChild(info);

        var play = el('a', 'link-tile is-play');
        play.href = 'https://www.roblox.com/games/' + encodeURIComponent(game.rootPlaceId);
        play.target = '_blank';
        play.rel = 'noopener noreferrer';
        var pi = el('i', 'bi bi-play-fill'); pi.setAttribute('aria-hidden', 'true');
        play.appendChild(pi);
        play.appendChild(el('span', '', 'Play on Roblox'));
        right.appendChild(play);

        row.appendChild(left);
        row.appendChild(right);
        article.appendChild(row);
        return article;
    }

    var games = [];
    var shown = 0;
    function showMore() {
        games.slice(shown, shown + PAGE).forEach(function (g) {
            var c = card(g);
            root.appendChild(c);
            var carousel = c.querySelector('.carousel');
            if (carousel && window.bootstrap) window.bootstrap.Carousel.getOrCreateInstance(carousel, { interval: 5000, ride: 'carousel' });
        });
        shown += PAGE;
        more.hidden = shown >= games.length;
    }
    more.addEventListener('click', showMore);

    fetch('/data/roblox-projects.json', { cache: 'no-cache' })
        .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
        .then(function (data) {
            games = Array.isArray(data.games) ? data.games : [];
            if (data.groupName) document.getElementById('projects-group').textContent = data.groupName;
            if (data.generatedAt) updated.textContent = 'Stats updated ' + df.format(new Date(data.generatedAt)) + '.';
            if (!games.length) {
                status.textContent = 'The project list is being refreshed. In the meantime, see every game on the community page below.';
                return;
            }
            status.textContent = '';
            status.hidden = true;
            showMore();
        })
        .catch(function () {
            status.textContent = 'Could not load the project list. See every game on the community page below.';
        });
})();
