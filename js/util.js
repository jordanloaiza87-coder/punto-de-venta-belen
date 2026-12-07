// Utilidades generales: dinero, fechas, texto y avisos.

export function pesos(n) {
    const v = Math.round(Number(n) || 0);
    return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('es-CL');
}

// "$1.500" -> 1500 ; "1500" -> 1500 ; "" -> null
export function parsePrecio(precio) {
    if (typeof precio === 'number') return precio;
    const d = String(precio == null ? '' : precio).replace(/[^0-9]/g, '');
    return d ? Number(d) : null;
}

// Stock guardado como número o texto ("5") -> número o null si no se controla
export function parseStock(stock) {
    if (stock === '' || stock == null) return null;
    const n = Number(String(stock).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
}

export function kg(n) {
    return (Number(n) || 0).toLocaleString('es-CL', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' kg';
}

export function cantidadTexto(item) {
    return item.porPeso ? kg(item.cantidad) : `${item.cantidad} u`;
}

export function inicioDia(fecha) {
    const d = fecha ? new Date(fecha) : new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
}

export function fechaInput(ts) {
    const d = new Date(ts);
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function desdeFechaInput(valor) {
    const [a, m, d] = valor.split('-').map(Number);
    return new Date(a, m - 1, d).getTime();
}

export function hora(ts) {
    return new Date(ts).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
}

export function fechaHora(ts) {
    return new Date(ts).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// "Sábado 6 de diciembre"
export function fechaLarga(ts) {
    const t = new Date(ts).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });
    return t.charAt(0).toUpperCase() + t.slice(1);
}

export function normalizar(t) {
    return (t || '').toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

// Búsqueda avanzada, igual a la del catálogo de precios: acepta errores de tipeo
// ("nugets", "chuelta"), palabras en cualquier orden ("king pollo") y partes de códigos de barra.
function normalizarBusqueda(texto) {
    return normalizar(texto).replace(/[^a-z0-9ñ]+/g, ' ').replace(/([a-zñ])\1+/g, '$1').trim();
}
function distancia(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
        const cur = [i];
        for (let j = 1; j <= n; j++) {
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        prev = cur;
    }
    return prev[n];
}
function palabraParecida(palabra, token) {
    if (palabra.startsWith(token)) return true;
    const permitidos = token.length >= 7 ? 2 : token.length >= 4 ? 1 : 0;
    if (!permitidos) return false;
    return distancia(token, palabra) <= permitidos || distancia(token, palabra.slice(0, token.length)) <= permitidos;
}
export function coincideBusqueda(texto, consulta) {
    const q = normalizarBusqueda(consulta);
    if (!q) return true;
    const t = normalizarBusqueda(texto);
    if (t.includes(q)) return true;
    const palabras = t.split(' ');
    return q.split(' ').every(tok => t.includes(tok) || palabras.some(p => palabraParecida(p, tok)));
}

export function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// "Caja 1 · Turno mañana"
export function textoCaja(t) {
    return `Caja ${t.caja || 1}` + (t.jornada ? ` · Turno ${t.jornada}` : '');
}

// Antes de las 14:00 se propone el turno de la mañana
export function jornadaSugerida() {
    return new Date().getHours() < 14 ? 'mañana' : 'tarde';
}

export const METODOS = {
    efectivo: { nombre: 'Efectivo' },
    debito: { nombre: 'Débito' },
    credito: { nombre: 'Crédito' }
};

// Efectivo que debería haber en la caja: inicial + ventas en efectivo - retiros a proveedores
export function efectivoEnCaja(t) {
    return (t.montoInicial || 0) + (t.totales ? t.totales.efectivo : 0) - (t.retiros || 0);
}

export function totalesVacios() {
    return { efectivo: 0, debito: 0, credito: 0 };
}

// Foto del producto: exactamente la misma dirección que usa el catálogo de precios
// (campo "imagen" del producto, optimizada a 400 px), así es la misma foto y se comparte la memoria del navegador
export function urlImagen(url) {
    if (!url || typeof url !== 'string') return '';
    if (url.startsWith('data:') || !url.startsWith('http')) return url;
    return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=400&q=78&output=webp`;
}

// <img> con respaldo: si falla la versión liviana usa la original, y si también falla muestra la inicial
export function imagenHtml(url, nombre, clase, tam = 48) {
    const inicial = esc((nombre || '?').trim().charAt(0).toUpperCase());
    const medida = `width="${tam}" height="${tam}" style="width:${tam}px;height:${tam}px;object-fit:cover"`;
    if (!url) return `<span class="${clase} sin-foto" style="width:${tam}px;height:${tam}px">${inicial}</span>`;
    return `<img class="${clase}" ${medida} src="${esc(urlImagen(url))}" data-original="${esc(url)}" data-inicial="${inicial}" alt="" loading="lazy" decoding="async"
        onerror="if(this.dataset.original && this.src !== this.dataset.original){this.src=this.dataset.original;}else{const s=document.createElement('span');s.className=this.className+' sin-foto';s.textContent=this.dataset.inicial;this.replaceWith(s);}">`;
}

// Deja solo números en un campo (y un punto/coma decimal con hasta 3 decimales si se permite)
export function soloNumeros(input, conDecimales = true) {
    if (!input) return;
    input.addEventListener('input', () => {
        let v = input.value.replace(',', '.').replace(conDecimales ? /[^0-9.]/g : /[^0-9]/g, '');
        if (conDecimales) {
            const i = v.indexOf('.');
            if (i !== -1) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '').slice(0, 3);
        }
        if (v !== input.value) input.value = v;
    });
}

// Aviso flotante
let timerAviso;
export function aviso(texto, tipo = 'ok') {
    let el = document.getElementById('aviso');
    if (!el) {
        el = document.createElement('div');
        el.id = 'aviso';
        document.body.appendChild(el);
    }
    el.className = 'aviso ' + tipo;
    el.textContent = texto;
    requestAnimationFrame(() => el.classList.add('visible'));
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => el.classList.remove('visible'), tipo === 'error' ? 4500 : 2200);
}

export function $(sel, raiz = document) { return raiz.querySelector(sel); }
export function $$(sel, raiz = document) { return [...raiz.querySelectorAll(sel)]; }

export function abrirModal(id) {
    const m = document.getElementById(id);
    m.classList.add('abierto');
    const foco = m.querySelector('[autofocus]');
    if (foco) setTimeout(() => foco.focus(), 60);
}

export function cerrarModal(id) {
    document.getElementById(id).classList.remove('abierto');
}

export function sonido(ok = true) {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.value = ok ? 1150 : 360;
        g.gain.value = 0.12;
        osc.connect(g); g.connect(ctx.destination);
        osc.start(); osc.stop(ctx.currentTime + (ok ? 0.09 : 0.25));
    } catch (e) {}
}
