// Runs synchronously in <head> so the saved theme applies before first paint
// (an external file because the Content-Security-Policy forbids inline scripts).
(function () {
    var saved = null;
    try { saved = localStorage.getItem('adonis.theme'); } catch (e) { /* storage blocked */ }
    var theme = saved === 'light' || saved === 'dark'
        ? saved
        : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    document.documentElement.setAttribute('data-bs-theme', theme);
})();
