/*
 * Capa de datos del punto de venta.
 *  - Modo real: Firebase (misma base que el catálogo). Colecciones:
 *      productos (compartida con el catálogo), ventas, turnos, retiros, retiroFotos, movimientosStock, config
 *  - Solo entran las cuentas de config.js (Caja 1, Caja 2, Jefa y el celular de retiros).
 *  - Modo demostración: todo se guarda en este equipo (localStorage), para practicar sin tocar datos reales.
 * Ambos modos exponen exactamente las mismas funciones.
 */
import { firebaseConfig, BALANZA_POR_DEFECTO, perfilDeCuenta } from './config.js';
import { parsePrecio, parseStock, totalesVacios } from './util.js';

const FB = 'https://www.gstatic.com/firebasejs/12.14.0/';

export const MODO_DEMO = new URLSearchParams(location.search).has('demo');

const redondear3 = (n) => Math.round(n * 1000) / 1000;

function aProducto(id, d) {
    const codigos = Array.isArray(d.codigos) ? d.codigos : (d.codigo ? [d.codigo] : []);
    return {
        id,
        nombre: d.nombre || '(sin nombre)',
        precio: parsePrecio(d.precio),
        categoria: (d.categoria || 'SIN CATEGORÍA').trim().toUpperCase(),
        codigos: codigos.map(c => String(c).trim()).filter(Boolean),
        plu: d.plu ? String(d.plu).trim() : '',
        porPeso: !!d.ventaPorPeso,
        stock: parseStock(d.stock),
        stockEsNumero: typeof d.stock === 'number',
        stockMinimo: d.stockMinimo != null ? Number(d.stockMinimo) : null,
        imagen: d.imagen || ''
    };
}

function nombresCategorias(docs) {
    return [...new Set(docs.map(d => (d.nombre || '').trim().toUpperCase()).filter(Boolean))];
}

// Agrupa las cantidades vendidas por producto (para descontar stock una sola vez por producto)
function cantidadesPorProducto(items) {
    const m = {};
    items.forEach(it => { m[it.id] = redondear3((m[it.id] || 0) + Number(it.cantidad)); });
    return m;
}

// Revisa si se puede abrir esa caja según las cajas que ya están abiertas
export function validarMontoInicial(monto) {
    return Number(monto) > 0 ? null : 'La caja debe empezar con un monto mayor a $0.';
}

// sinConexion: sin internet no se puede saber si la Caja 1 ya abrió, así que la Caja 2 no la espera
export function validarApertura(caja, abiertas, sinConexion = false) {
    if (abiertas.some(t => (t.caja || 1) === caja)) {
        const t = abiertas.find(x => (x.caja || 1) === caja);
        return `La Caja ${caja} ya está abierta por ${t.cajeraNombre}.`;
    }
    if (caja === 2 && !sinConexion && !abiertas.some(t => (t.caja || 1) === 1)) {
        return 'La Caja 2 está esperando que la Caja 1 se abra con su monto inicial.';
    }
    return null;
}

function nuevoTurno(usuario, montoInicial, caja, jornada) {
    return {
        cajeraUid: usuario.uid, cajeraNombre: usuario.nombre, abiertoTs: Date.now(),
        caja, jornada, montoInicial, estado: 'abierto', totales: totalesVacios(), ventas: 0, retiros: 0
    };
}

// Retiro de efectivo de la caja (pago a un proveedor). Queda "pendiente" hasta que el celular
// del negocio envía la foto de la boleta; ahí pasa a "confirmado".
export function validarRetiro(monto, proveedor, efectivoEnCaja) {
    if (!(Number(monto) > 0)) return 'Escribe el monto del retiro.';
    if (!String(proveedor || '').trim()) return 'Escribe a quién se le paga (proveedor o motivo).';
    if (Number(monto) > efectivoEnCaja) return 'No hay tanto efectivo en la caja.';
    return null;
}

function datosRetiro(turno, usuario, monto, proveedor) {
    return {
        ts: Date.now(),
        turnoId: turno.id,
        caja: turno.caja || 1,
        jornada: turno.jornada || '',
        cajeraUid: usuario.uid,
        cajeraNombre: usuario.nombre,
        monto: Math.round(Number(monto)),
        proveedor: String(proveedor).trim().slice(0, 120),
        estado: 'pendiente'
    };
}

function datosVenta({ items, total, metodo, recibido, vuelto, turno, usuario }) {
    return {
        ts: Date.now(),
        turnoId: turno.id,
        caja: turno.caja || 1,
        jornada: turno.jornada || '',
        cajeraUid: usuario.uid,
        cajeraNombre: usuario.nombre,
        items: items.map(it => ({
            id: it.id, nombre: it.nombre, precio: it.precio,
            cantidad: it.cantidad, porPeso: !!it.porPeso, subtotal: it.subtotal
        })),
        total,
        metodo,
        recibido: metodo === 'efectivo' ? (recibido || total) : null,
        vuelto: metodo === 'efectivo' ? (vuelto || 0) : null,
        anulada: false
    };
}

/* =====================================================================
 *  MODO REAL (Firebase)
 * ===================================================================== */
async function crearApiFirebase() {
    const [{ initializeApp }, A, F] = await Promise.all([
        import(FB + 'firebase-app.js'),
        import(FB + 'firebase-auth.js'),
        import(FB + 'firebase-firestore.js')
    ]);

    const app = initializeApp(firebaseConfig);
    const auth = A.getAuth(app);
    let db;
    try {
        // Guarda los datos en el equipo: si se corta internet la caja sigue vendiendo y sincroniza después
        db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
    } catch (e) {
        db = F.getFirestore(app);
    }

    const col = (n) => F.collection(db, n);
    const ref = (n, id) => F.doc(db, n, id);

    // Ajusta el stock de un producto dentro de un lote de escrituras
    function ajustarStock(lote, producto, cambio) {
        if (!producto || producto.stock === null) return; // ese producto no lleva control de stock
        if (producto.stockEsNumero) {
            lote.update(ref('productos', producto.id), { stock: F.increment(cambio) });
        } else {
            // el stock venía como texto (ej. desde el admin de tortas): se guarda ya como número
            lote.update(ref('productos', producto.id), { stock: redondear3(producto.stock + cambio) });
        }
    }

    // ---------- Cambios guardados en el equipo que todavía no llegan a internet ----------
    let pendientes = 0;            // escrituras de esta sesión sin confirmar por el servidor
    let pendientesAnteriores = false; // quedaron cambios sin subir de una vez anterior
    const oyentesPendientes = new Set();
    const avisarPendientes = () => oyentesPendientes.forEach(cb => cb({ cantidad: pendientes, anteriores: pendientesAnteriores }));
    function seguirEnvio(envio) {
        pendientes++;
        avisarPendientes();
        envio.catch(err => console.error('Error al sincronizar:', err))
            .finally(() => { pendientes--; avisarPendientes(); });
        return envio;
    }

    // Firebase confirma recién cuando llega al servidor; sin internet queda guardado en el equipo
    // y se envía solo al volver la conexión. La caja no se queda esperando.
    async function confirmar(lote) {
        const envio = seguirEnvio(lote.commit());
        return Promise.race([
            envio.then(() => 'ok'),
            new Promise(r => setTimeout(() => r('pendiente'), navigator.onLine ? 4000 : 300))
        ]);
    }

    // Lecturas: con internet pregunta al servidor (máx. 5 s); sin internet usa lo guardado en el equipo
    const conLimite = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('lento')), ms))]);
    async function leerConsulta(q) {
        if (!navigator.onLine) return F.getDocsFromCache(q);
        try { return await conLimite(F.getDocs(q), 5000); }
        catch (err) { if (err.code === 'permission-denied') throw err; return F.getDocsFromCache(q); }
    }
    async function leerDoc(r) {
        if (navigator.onLine) {
            try { return await conLimite(F.getDoc(r), 5000); }
            catch (err) { if (err.code === 'permission-denied') throw err; }
        }
        return F.getDocFromCache(r).catch(() => null);
    }

    return {
        modo: 'real',

        // ---------- Sesión ----------
        alCambiarSesion(cb) {
            return A.onAuthStateChanged(auth, (u) => {
                if (u) {
                    // ¿Quedaron cambios sin subir de antes (por ejemplo se apagó el equipo sin internet)?
                    let listo = false;
                    F.waitForPendingWrites(db).then(() => { listo = true; if (pendientesAnteriores) { pendientesAnteriores = false; avisarPendientes(); } }).catch(() => {});
                    setTimeout(() => { if (!listo) { pendientesAnteriores = true; avisarPendientes(); } }, 1500);
                }
                cb(u ? { uid: u.uid, email: u.email } : null);
            });
        },

        // Avisa cuántos cambios faltan por subir a internet
        alCambiarPendientes(cb) { oyentesPendientes.add(cb); cb({ cantidad: pendientes, anteriores: pendientesAnteriores }); },
        hayPendientes: () => pendientes > 0 || pendientesAnteriores,
        entrar: (email, clave) => A.signInWithEmailAndPassword(auth, email, clave),
        salir: () => A.signOut(auth),

        // Solo las cuentas de config.js tienen perfil; cualquier otra no entra
        async perfil(cuenta) { return perfilDeCuenta(cuenta); },

        // ---------- Productos ----------
        escucharProductos(cb) {
            return F.onSnapshot(col('productos'), s => cb(s.docs.map(d => aProducto(d.id, d.data()))),
                err => { console.error(err); cb(null, err); });
        },

        async actualizarProducto(id, cambios) {
            const lote = F.writeBatch(db);
            lote.update(ref('productos', id), cambios);
            return confirmar(lote);
        },

        // Categorías del catálogo (también las que todavía no tienen productos)
        escucharCategorias(cb) {
            return F.onSnapshot(col('categorias'), s => cb(nombresCategorias(s.docs.map(d => d.data()))),
                err => { console.error(err); cb([]); });
        },

        // Solo la jefa: cambia el precio (queda igual que si se editara en el catálogo, con su historial)
        async cambiarPrecio(producto, precio, usuario) {
            const lote = F.writeBatch(db);
            lote.update(ref('productos', producto.id), { precio: '$' + Math.round(precio), precioActualizadoEn: Date.now() });
            lote.set(F.doc(col('historial')), {
                usuario: usuario.email, accion: 'EDITAR PRECIO',
                producto: `${producto.nombre} (${producto.precio == null ? 'sin precio' : '$' + producto.precio} → $${Math.round(precio)})`,
                fecha: new Date().toLocaleString('es-CL'), timestamp: Date.now()
            });
            return confirmar(lote);
        },

        async moverStock(producto, cambio, motivo, usuario) {
            const lote = F.writeBatch(db);
            if (producto.stock === null) {
                lote.update(ref('productos', producto.id), { stock: redondear3(cambio) });
            } else {
                ajustarStock(lote, producto, cambio);
            }
            lote.set(F.doc(col('movimientosStock')), {
                ts: Date.now(), productoId: producto.id, nombre: producto.nombre,
                cambio, motivo, uid: usuario.uid, usuario: usuario.nombre
            });
            return confirmar(lote);
        },

        // ---------- Turnos de caja ----------
        // El turno abierto de esa caja (Caja 1 o Caja 2)
        async turnoAbierto(caja) {
            const s = await leerConsulta(F.query(col('turnos'), F.where('caja', '==', caja), F.where('estado', '==', 'abierto'), F.limit(1)));
            return s.empty ? null : { id: s.docs[0].id, ...s.docs[0].data() };
        },

        async abrirTurno(usuario, montoInicial, caja, jornada) {
            const s = await leerConsulta(F.query(col('turnos'), F.where('estado', '==', 'abierto')));
            const sinConexion = !navigator.onLine || s.metadata.fromCache;
            const problema = validarMontoInicial(montoInicial) || validarApertura(caja, s.docs.map(d => d.data()), sinConexion);
            if (problema) throw new Error(problema);
            const datos = nuevoTurno(usuario, montoInicial, caja, jornada);
            const r = F.doc(col('turnos'));
            const lote = F.writeBatch(db);
            lote.set(r, datos);
            await confirmar(lote);
            return { id: r.id, ...datos };
        },

        escucharTurno(id, cb) {
            return F.onSnapshot(ref('turnos', id), d => cb(d.exists() ? { id: d.id, ...d.data() } : null));
        },

        async cerrarTurno(id, datos) {
            const lote = F.writeBatch(db);
            lote.update(ref('turnos', id), { ...datos, estado: 'cerrado', cerradoTs: Date.now() });
            return confirmar(lote);
        },

        escucharTurnosAbiertos(cb) {
            return F.onSnapshot(F.query(col('turnos'), F.where('estado', '==', 'abierto')),
                s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))));
        },

        escucharCierres(desde, hasta, cb) {
            return F.onSnapshot(F.query(col('turnos'), F.where('cerradoTs', '>=', desde), F.where('cerradoTs', '<', hasta), F.orderBy('cerradoTs', 'desc')),
                s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), err => { console.error(err); cb([]); });
        },

        // ---------- Ventas ----------
        async registrarVenta(venta, productosPorId) {
            const lote = F.writeBatch(db);
            const datos = datosVenta(venta);
            lote.set(F.doc(col('ventas')), datos);
            lote.update(ref('turnos', venta.turno.id), {
                [`totales.${venta.metodo}`]: F.increment(venta.total),
                ventas: F.increment(1)
            });
            const cant = cantidadesPorProducto(venta.items);
            Object.keys(cant).forEach(id => ajustarStock(lote, productosPorId[id], -cant[id]));
            return confirmar(lote);
        },

        escucharVentas(desde, hasta, cb) {
            return F.onSnapshot(F.query(col('ventas'), F.where('ts', '>=', desde), F.where('ts', '<', hasta), F.orderBy('ts', 'desc')),
                s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), err => { console.error(err); cb([]); });
        },

        async anularVenta(venta, productosPorId, usuario, turnoSigueAbierto) {
            const lote = F.writeBatch(db);
            lote.update(ref('ventas', venta.id), { anulada: true, anuladaTs: Date.now(), anuladaPor: usuario.nombre });
            // Si la caja ya se cerró, su cuadre queda como estaba (la anulación se ve en la lista de ventas)
            if (turnoSigueAbierto) {
                lote.update(ref('turnos', venta.turnoId), {
                    [`totales.${venta.metodo}`]: F.increment(-venta.total),
                    ventas: F.increment(-1)
                });
            }
            const cant = cantidadesPorProducto(venta.items);
            Object.keys(cant).forEach(id => ajustarStock(lote, productosPorId[id], cant[id]));
            return confirmar(lote);
        },

        // ---------- Retiros ----------
        async registrarRetiro(turno, usuario, monto, proveedor) {
            const lote = F.writeBatch(db);
            // No toca la caja todavía: se descuenta recién cuando el celular lo confirma con la foto
            lote.set(F.doc(col('retiros')), datosRetiro(turno, usuario, monto, proveedor));
            return confirmar(lote);
        },

        // Solo mientras espera la foto (por si se anotó mal)
        async anularRetiro(retiro, usuario) {
            const lote = F.writeBatch(db);
            lote.update(ref('retiros', retiro.id), { estado: 'anulado', anuladoTs: Date.now(), anuladoPor: usuario.nombre });
            return confirmar(lote);
        },

        escucharRetirosTurno(turnoId, cb) {
            return F.onSnapshot(F.query(col('retiros'), F.where('turnoId', '==', turnoId)),
                s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.ts - a.ts)), err => { console.error(err); cb([]); });
        },

        escucharRetiros(desde, hasta, cb) {
            return F.onSnapshot(F.query(col('retiros'), F.where('ts', '>=', desde), F.where('ts', '<', hasta), F.orderBy('ts', 'desc')),
                s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), err => { console.error(err); cb([]); });
        },

        escucharRetirosPendientes(cb) {
            return F.onSnapshot(F.query(col('retiros'), F.where('estado', '==', 'pendiente')),
                s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.ts - b.ts)), err => { console.error(err); cb(null, err); });
        },

        // Desde el celular del negocio: guarda la foto y confirma el retiro (espera a que llegue al servidor)
        async confirmarRetiro(retiro, foto, usuario) {
            const lote = F.writeBatch(db);
            const ahora = Date.now();
            lote.set(ref('retiroFotos', retiro.id), { foto, ts: ahora, retiroId: retiro.id });
            lote.update(ref('retiros', retiro.id), { estado: 'confirmado', fotoTs: ahora, confirmadoPor: usuario.nombre });
            // Recién ahora el dinero sale de la caja
            lote.update(ref('turnos', retiro.turnoId), { retiros: F.increment(retiro.monto) });
            await lote.commit();
        },

        async fotoRetiro(id) {
            const s = await F.getDoc(ref('retiroFotos', id));
            return s.exists() ? s.data().foto : null;
        },

        // ---------- Configuración ----------
        async leerConfig() {
            const s = await leerDoc(ref('config', 'caja')).catch(() => null);
            return { ...BALANZA_POR_DEFECTO, ...(s && s.exists() ? s.data() : {}) };
        },
        async guardarConfig(cfg) {
            const lote = F.writeBatch(db);
            lote.set(ref('config', 'caja'), cfg, { merge: true });
            return confirmar(lote);
        }
    };
}

/* =====================================================================
 *  MODO DEMOSTRACIÓN (todo en este equipo)
 * ===================================================================== */
// Lee los productos reales del catálogo (son públicos) para que la demo muestre lo mismo que la aplicación.
// Es solo una copia: lo que se venda o cambie en la demo no toca los datos reales.
function valorRest(v) {
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(valorRest);
    if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, valorRest(x)]));
    return null;
}
async function productosRealesParaDemo(coleccion = 'productos') {
    const base = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/${coleccion}?pageSize=300`;
    const lista = [];
    let token = '';
    for (let pagina = 0; pagina < 20; pagina++) {
        const r = await fetch(base + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const d = await r.json();
        (d.documents || []).forEach(doc => {
            const campos = Object.fromEntries(Object.entries(doc.fields || {}).map(([k, x]) => [k, valorRest(x)]));
            lista.push({ id: doc.name.split('/').pop(), ...campos });
        });
        if (!d.nextPageToken) break;
        token = d.nextPageToken;
    }
    return lista;
}

async function crearApiDemo() {
    const P = 'pos_demo_';
    const subs = {};
    const leer = (k, def) => { try { const v = JSON.parse(localStorage.getItem(P + k)); return v == null ? def : v; } catch (e) { return def; } };
    const guardar = (k, v) => { localStorage.setItem(P + k, JSON.stringify(v)); (subs[k] || []).forEach(fn => fn()); };
    const escuchar = (k, fn) => { (subs[k] = subs[k] || []).push(fn); fn(); return () => { subs[k] = subs[k].filter(f => f !== fn); }; };
    // Otra pestaña (por ejemplo la app del celular en modo demo) cambió algo: avisar aquí también
    window.addEventListener('storage', (e) => {
        if (e.key && e.key.startsWith(P)) (subs[e.key.slice(P.length)] || []).forEach(fn => fn());
    });
    // La sesión es por pestaña: así se puede probar la caja y el celular al mismo tiempo
    const sesionActual = () => sessionStorage.getItem(P + 'sesion');
    const nuevoId = () => Math.random().toString(36).slice(2, 10);

    // La demo usa una copia de los productos reales del catálogo (se vuelve a copiar cada vez que se abre)
    try {
        const reales = await productosRealesParaDemo();
        if (reales.length) localStorage.setItem(P + 'productos', JSON.stringify(reales));
        const cats = await productosRealesParaDemo('categorias');
        if (cats.length) localStorage.setItem(P + 'categorias', JSON.stringify(nombresCategorias(cats)));
    } catch (e) {
        console.warn('Demo sin conexión: se usan productos de ejemplo', e);
    }

    if (!leer('productos', null)) {
        const p = (nombre, precio, categoria, codigos, extra = {}) => ({ id: nuevoId(), nombre, precio, categoria, codigos, ...extra });
        guardar('productos', [
            p('Marraqueta', '$2.600', 'PANADERÍA', [], { ventaPorPeso: true, plu: '00001', stock: 25 }),
            p('Hallulla', '$2.600', 'PANADERÍA', [], { ventaPorPeso: true, plu: '00002', stock: 20 }),
            p('Pan amasado', '$300', 'PANADERÍA', ['1001'], { stock: 40 }),
            p('Plátano', '$1.290', 'FRUTERIA', [], { ventaPorPeso: true, plu: '00010', stock: 8 }),
            p('Palta Hass', '$4.990', 'FRUTERIA', [], { ventaPorPeso: true, plu: '00011', stock: 3 }),
            p('Coca Cola 1.5L', '$2.100', 'BEBIDAS', ['7801610001196'], { stock: 24 }),
            p('Agua Benedictino 1.5L', '$1.000', 'BEBIDAS', ['7802820600117'], { stock: 4 }),
            p('Leche entera 1L', '$1.190', 'LÁCTEOS', ['7802910003150'], { stock: 18 }),
            p('Nuggets Pollo King 300g', '$1.300', 'AGROSUPER', ['7809611711236'], { stock: 10 }),
            p('Chuleta centro', '$1.250', 'AGROSUPER', ['7801930011370'], { stock: 6 }),
            p('Kuchen de manzana', '$1.800', 'KUCHEN', ['2001'], { stock: '5' }),
            p('Empanada de pino', '$1.500', 'EMPANADAS', ['2002'])
        ]);
    }

    const productos = () => leer('productos', []).map(d => aProducto(d.id, d));
    function modificarProducto(id, fn) {
        const lista = leer('productos', []);
        const p = lista.find(x => x.id === id);
        if (p) fn(p);
        guardar('productos', lista);
    }
    function sumarStock(id, cambio) {
        modificarProducto(id, p => {
            const actual = parseStock(p.stock);
            if (actual !== null) p.stock = redondear3(actual + cambio);
        });
    }
    function modificarTurno(id, fn) {
        const lista = leer('turnos', []);
        const t = lista.find(x => x.id === id);
        if (t) fn(t);
        guardar('turnos', lista);
    }

    return {
        modo: 'demo',

        alCambiarSesion(cb) {
            return escuchar('sesion-local', () => {
                const email = sesionActual();
                cb(email ? { uid: 'demo-' + email.split('@')[0], email } : null);
            });
        },
        async entrar(email) {
            sessionStorage.setItem(P + 'sesion', email);
            (subs['sesion-local'] || []).forEach(fn => fn());
        },
        async salir() {
            sessionStorage.removeItem(P + 'sesion');
            (subs['sesion-local'] || []).forEach(fn => fn());
        },
        alCambiarPendientes(cb) { cb({ cantidad: 0, anteriores: false }); },
        hayPendientes: () => false,
        async perfil(cuenta) { return perfilDeCuenta(cuenta); },

        escucharProductos: (cb) => escuchar('productos', () => cb(productos())),
        async actualizarProducto(id, cambios) { modificarProducto(id, p => Object.assign(p, cambios)); },
        escucharCategorias: (cb) => escuchar('categorias', () => cb(leer('categorias', ['FRUTERIA']))),
        async cambiarPrecio(producto, precio) {
            modificarProducto(producto.id, p => { p.precio = '$' + Math.round(precio); p.precioActualizadoEn = Date.now(); });
            return 'ok';
        },
        async moverStock(producto, cambio, motivo, usuario) {
            modificarProducto(producto.id, p => {
                const actual = parseStock(p.stock);
                p.stock = redondear3((actual === null ? 0 : actual) + cambio);
            });
            const movs = leer('movimientos', []);
            movs.push({ ts: Date.now(), productoId: producto.id, nombre: producto.nombre, cambio, motivo, usuario: usuario.nombre });
            guardar('movimientos', movs);
            return 'ok';
        },

        async turnoAbierto(caja) { return leer('turnos', []).find(t => (t.caja || 1) === caja && t.estado === 'abierto') || null; },
        async abrirTurno(usuario, montoInicial, caja, jornada) {
            const problema = validarMontoInicial(montoInicial) || validarApertura(caja, leer('turnos', []).filter(t => t.estado === 'abierto'));
            if (problema) throw new Error(problema);
            const t = { id: nuevoId(), ...nuevoTurno(usuario, montoInicial, caja, jornada) };
            guardar('turnos', [...leer('turnos', []), t]);
            return t;
        },
        escucharTurno: (id, cb) => escuchar('turnos', () => cb(leer('turnos', []).find(t => t.id === id) || null)),
        async cerrarTurno(id, datos) { modificarTurno(id, t => Object.assign(t, datos, { estado: 'cerrado', cerradoTs: Date.now() })); },
        escucharTurnosAbiertos: (cb) => escuchar('turnos', () => cb(leer('turnos', []).filter(t => t.estado === 'abierto'))),
        escucharCierres: (desde, hasta, cb) => escuchar('turnos', () => cb(
            leer('turnos', []).filter(t => t.cerradoTs >= desde && t.cerradoTs < hasta).sort((a, b) => b.cerradoTs - a.cerradoTs))),

        async registrarVenta(venta) {
            const datos = { id: nuevoId(), ...datosVenta(venta) };
            guardar('ventas', [...leer('ventas', []), datos]);
            modificarTurno(venta.turno.id, t => { t.totales[venta.metodo] += venta.total; t.ventas += 1; });
            const cant = cantidadesPorProducto(venta.items);
            Object.keys(cant).forEach(id => sumarStock(id, -cant[id]));
            return 'ok';
        },
        escucharVentas: (desde, hasta, cb) => escuchar('ventas', () => cb(
            leer('ventas', []).filter(v => v.ts >= desde && v.ts < hasta).sort((a, b) => b.ts - a.ts))),
        async anularVenta(venta, _p, usuario, turnoSigueAbierto) {
            const lista = leer('ventas', []);
            Object.assign(lista.find(v => v.id === venta.id) || {}, { anulada: true, anuladaTs: Date.now(), anuladaPor: usuario.nombre });
            guardar('ventas', lista);
            if (turnoSigueAbierto) modificarTurno(venta.turnoId, t => { t.totales[venta.metodo] -= venta.total; t.ventas -= 1; });
            const cant = cantidadesPorProducto(venta.items);
            Object.keys(cant).forEach(id => sumarStock(id, cant[id]));
            return 'ok';
        },

        async registrarRetiro(turno, usuario, monto, proveedor) {
            guardar('retiros', [...leer('retiros', []), { id: nuevoId(), ...datosRetiro(turno, usuario, monto, proveedor) }]);
            return 'ok';
        },
        async anularRetiro(retiro, usuario) {
            const lista = leer('retiros', []);
            const r = lista.find(x => x.id === retiro.id);
            if (!r || r.estado !== 'pendiente') throw new Error('Ese retiro ya no está pendiente.');
            Object.assign(r, { estado: 'anulado', anuladoTs: Date.now(), anuladoPor: usuario.nombre });
            guardar('retiros', lista);
            return 'ok';
        },
        escucharRetirosTurno: (turnoId, cb) => escuchar('retiros', () => cb(
            leer('retiros', []).filter(r => r.turnoId === turnoId).sort((a, b) => b.ts - a.ts))),
        escucharRetiros: (desde, hasta, cb) => escuchar('retiros', () => cb(
            leer('retiros', []).filter(r => r.ts >= desde && r.ts < hasta).sort((a, b) => b.ts - a.ts))),
        escucharRetirosPendientes: (cb) => escuchar('retiros', () => cb(
            leer('retiros', []).filter(r => r.estado === 'pendiente').sort((a, b) => a.ts - b.ts))),
        async confirmarRetiro(retiro, foto, usuario) {
            const lista = leer('retiros', []);
            const r = lista.find(x => x.id === retiro.id);
            if (!r || r.estado !== 'pendiente') throw new Error('Ese retiro ya no está pendiente.');
            const fotos = leer('fotos', {});
            fotos[retiro.id] = foto;
            guardar('fotos', fotos);
            Object.assign(r, { estado: 'confirmado', fotoTs: Date.now(), confirmadoPor: usuario.nombre });
            guardar('retiros', lista);
            modificarTurno(retiro.turnoId, t => { t.retiros = (t.retiros || 0) + retiro.monto; });
        },
        async fotoRetiro(id) { return leer('fotos', {})[id] || null; },

        async leerConfig() { return { ...BALANZA_POR_DEFECTO, ...leer('config', {}) }; },
        async guardarConfig(cfg) { guardar('config', { ...leer('config', {}), ...cfg }); }
    };
}

export async function crearApi() {
    return MODO_DEMO ? crearApiDemo() : crearApiFirebase();
}
