// Permite instalar la aplicación en el equipo (queda con su ícono y su propia ventana).
// Script clásico: se carga temprano para no perder el aviso "beforeinstallprompt" del navegador.
(function () {
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', function () {
            navigator.serviceWorker.register('sw.js').catch(function (err) { console.warn('Service worker:', err); });
        });
    }

    var avisoInstalar = null;
    var yaInstalada = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

    function botones() { return document.querySelectorAll('[data-instalar]'); }
    function mostrar(si) { botones().forEach(function (b) { b.hidden = !si; }); }

    window.addEventListener('beforeinstallprompt', function (e) {
        e.preventDefault();
        avisoInstalar = e;
        if (!yaInstalada) mostrar(true);
    });

    window.addEventListener('appinstalled', function () {
        avisoInstalar = null;
        mostrar(false);
    });

    document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-instalar]');
        if (!b || !avisoInstalar) return;
        avisoInstalar.prompt();
        avisoInstalar.userChoice.finally(function () { avisoInstalar = null; mostrar(false); });
    });
})();
