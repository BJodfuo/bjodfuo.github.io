// Small progressive enhancements for bjodfuo.github.io. No third-party code, no tracking.
// Every page works without this file; it only adds the copy-to-clipboard button.
(function () {
    'use strict';

    document.querySelectorAll('[data-copy]').forEach(function (btn) {
        btn.hidden = false; // the button is hidden until JS can make it work
        btn.addEventListener('click', function () {
            var status = document.getElementById(btn.getAttribute('aria-controls'));
            var value = btn.getAttribute('data-copy');
            var done = function (msg) {
                if (!status) return;
                status.textContent = msg;
                setTimeout(function () { status.textContent = ''; }, 2500);
            };
            if (!navigator.clipboard) { done(value); return; }
            navigator.clipboard.writeText(value).then(
                function () { done('Email address copied.'); },
                function () { done(value); }
            );
        });
    });
})();
