// Service worker de Caja Belén: guarda el programa en el equipo para que abra y funcione sin internet.
// Con internet siempre usa la versión publicada más nueva (y la vuelve a guardar);
// sin internet usa la copia guardada. Los datos (ventas, turnos...) los guarda Firebase en el equipo.
const CACHE = 'caja-belen-v1';
const PRECARGA = [
    "./",
    "index.html",
    "manifest.webmanifest",
    "css/estilos.css",
    "css/splash.css",
    "js/app.js",
    "js/balanza.js",
    "js/caja.js",
    "js/cierre.js",
    "js/config.js",
    "js/datos.js",
    "js/estado.js",
    "js/panel.js",
    "js/retiros.js",
    "js/util.js",
    "js/splash.js",
    "js/instalar.js",
    "img/logo.png",
    "img/icono.png",
    "img/icon-192.png",
    "img/icon-512.png",
    "img/chef-brazo.webp",
    "img/chef-cabeza.webp",
    "img/chef-cuerpo.webp",
    "img/chef-gorro.webp",
    "https://www.gstatic.com/firebasejs/12.14.0/firebase-app.js",
    "https://www.gstatic.com/firebasejs/12.14.0/firebase-auth.js",
    "https://www.gstatic.com/firebasejs/12.14.0/firebase-firestore.js",
    "https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Nunito:wght@500;600;700;800&display=swap",
    "https://fonts.googleapis.com/css2?family=Lobster&text=Bel%C3%A9n&display=block"
];
const EXTERNOS = ['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
    self.skipWaiting();
    e.waitUntil(caches.open(CACHE).then(c => Promise.all(PRECARGA.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => null)))));
});

self.addEventListener('activate', (e) => {
    e.waitUntil(caches.keys()
        .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
        .then(() => self.clients.claim()));
});

async function desdeCache(req) {
    return (await caches.match(req))
        || (await caches.match(req, { ignoreSearch: true }))
        || (req.mode === 'navigate' ? await caches.match('./', { ignoreSearch: true }) : undefined);
}

async function guardar(req, r) {
    if (r && (r.ok || r.type === 'opaque')) {
        const c = await caches.open(CACHE);
        await c.put(req, r.clone());
    }
    return r;
}

// Archivos del programa: primero internet (máx. 4 s); si no hay o tarda, la copia guardada
async function redPrimero(req) {
    if (self.navigator && self.navigator.onLine === false) {
        const c = await desdeCache(req);
        if (c) return c;
    }
    const red = fetch(req).then(r => guardar(req, r));
    red.catch(() => {});   // si ya se respondió con la copia guardada, el error de red no importa
    const tiempo = new Promise(res => setTimeout(() => res('lento'), 4000));
    try {
        const r = await Promise.race([red, tiempo]);
        if (r !== 'lento') return r;
        const c = await desdeCache(req);
        return c || red;
    } catch (err) {
        const c = await desdeCache(req);
        if (c) return c;
        throw err;
    }
}

// Firebase y tipografías: tienen versión fija, se usa la copia guardada si existe
async function cachePrimero(req) {
    const c = await caches.match(req);
    if (c) return c;
    return fetch(req).then(r => guardar(req, r));
}

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin === self.location.origin) e.respondWith(redPrimero(req));
    else if (EXTERNOS.includes(url.hostname)) e.respondWith(cachePrimero(req));
    // lo demás (la base de datos de Firebase) pasa directo
});
