// Service worker mínimo: hace que el navegador permita instalar la aplicación.
// No guarda archivos en caché: siempre se usa la versión publicada más nueva.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* la red responde normalmente */ });
