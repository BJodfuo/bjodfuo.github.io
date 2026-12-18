// Adonis dashboard deep links. GitHub Pages only serves real files, so a path like
// /adonis/dashboard/economy lands on 404.html; send it to the hash route instead:
// /adonis/dashboard/#/economy. Loaded only by 404.html. Same-origin only.
(function () {
    'use strict';
    var base = '/adonis/dashboard';
    var path = location.pathname.replace(/\/+$/, '');
    if (path.toLowerCase() !== base && path.toLowerCase().indexOf(base + '/') !== 0) return;
    var rest = path.slice(base.length).replace(/^\/+/, '');
    // Only simple route segments are carried over (letters, digits, - and /).
    if (rest && !/^[A-Za-z0-9/-]{1,120}$/.test(rest)) rest = '';
    location.replace(base + '/' + (rest ? '#/' + rest : location.hash));
})();
