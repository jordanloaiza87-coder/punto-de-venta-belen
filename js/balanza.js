/*
 * Balanza:
 *  1) Conectada por cable (USB/serial): Chrome y Edge leen el peso en vivo (Web Serial).
 *     Sirve con balanzas que envían el peso como texto, por ejemplo "ST,GS,  0.532kg".
 *  2) Balanza etiquetadora: imprime un código EAN-13 que empieza con 2 y trae el peso o el precio.
 */

export const balanza = {
    soportada: 'serial' in navigator,
    conectada: false,
    pesoKg: null,       // último peso leído
    estable: false,     // la balanza dejó de moverse
    alCambiar: null,    // callback(balanza)
    _puerto: null,
    _lector: null,
    _ultimos: [],

    async conectar(baudios = 9600) {
        if (!this.soportada) throw new Error('Este navegador no puede conectarse a balanzas. Usa Chrome o Edge en el computador.');
        const puerto = await navigator.serial.requestPort();
        await puerto.open({ baudRate: Number(baudios) || 9600 });
        this._puerto = puerto;
        this.conectada = true;
        this._avisar();
        this._leer();
        navigator.serial.addEventListener('disconnect', (e) => {
            if (e.target === this._puerto) this._marcarDesconectada();
        });
    },

    async desconectar() {
        try { if (this._lector) await this._lector.cancel(); } catch (e) {}
        try { if (this._puerto) await this._puerto.close(); } catch (e) {}
        this._marcarDesconectada();
    },

    _marcarDesconectada() {
        this.conectada = false;
        this.pesoKg = null;
        this.estable = false;
        this._puerto = null;
        this._lector = null;
        this._avisar();
    },

    async _leer() {
        const decodificador = new TextDecoderStream();
        this._puerto.readable.pipeTo(decodificador.writable).catch(() => {});
        this._lector = decodificador.readable.getReader();
        let buffer = '';
        try {
            while (true) {
                const { value, done } = await this._lector.read();
                if (done) break;
                buffer += value;
                const lineas = buffer.split(/[\r\n\x02\x03]+/);
                buffer = lineas.pop();
                lineas.forEach(l => this._procesarLinea(l));
                if (buffer.length > 200) buffer = buffer.slice(-60);
            }
        } catch (e) {
            console.warn('Balanza:', e);
        }
        this._marcarDesconectada();
    },

    _procesarLinea(linea) {
        const peso = interpretarLineaBalanza(linea);
        if (peso === null) return;
        this._ultimos.push(peso);
        if (this._ultimos.length > 4) this._ultimos.shift();
        const marcaEstable = /\bST\b|STABLE|ESTABLE/i.test(linea);
        const repetido = this._ultimos.length >= 3 && this._ultimos.every(p => Math.abs(p - peso) < 0.002);
        this.pesoKg = peso;
        this.estable = marcaEstable || repetido;
        this._avisar();
    },

    _avisar() { if (typeof this.alCambiar === 'function') this.alCambiar(this); }
};

// "ST,GS,+0.532kg" -> 0.532 ; "  532 g" -> 0.532 ; "0,532" -> 0.532
export function interpretarLineaBalanza(linea) {
    const coincidencias = [...String(linea).matchAll(/([-+]?\d+(?:[.,]\d+)?)\s*(kg|g|lb)?/gi)];
    if (!coincidencias.length) return null;
    const ultima = coincidencias[coincidencias.length - 1];
    let valor = Number(ultima[1].replace(',', '.'));
    if (!Number.isFinite(valor)) return null;
    const unidad = (ultima[2] || '').toLowerCase();
    if (unidad === 'g') valor = valor / 1000;
    else if (unidad === 'lb') valor = valor * 0.45359237;
    else if (!unidad && !/[.,]/.test(ultima[1]) && valor > 50) valor = valor / 1000; // entero grande sin unidad = gramos
    return Math.max(0, Math.round(valor * 1000) / 1000);
}

/*
 * Código de balanza etiquetadora (EAN-13 que empieza con 2):
 *   devuelve { plu, pesoKg } o { plu, precio } según la configuración, o null si no es un código de balanza
 */
export function leerCodigoBalanza(codigo, cfg) {
    const c = String(codigo).trim();
    if (!/^2\d{12}$/.test(c)) return null;
    const plu = c.substr(cfg.pluInicio, cfg.pluLargo);
    const valor = Number(c.substr(cfg.valorInicio, cfg.valorLargo));
    if (!Number.isFinite(valor)) return null;
    return cfg.modo === 'precio' ? { plu, precio: valor } : { plu, pesoKg: valor / 1000 };
}
