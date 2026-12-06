/*
 * Capa de datos del punto de venta.
 *  - Modo real: Firebase (misma base que el catálogo). Colecciones:
 *      productos (compartida con el catálogo), ventas, turnos, usuarios, movimientosStock, config
 *  - Modo demostración: todo se guarda en este equipo (localStorage), para practicar sin tocar datos reales.
 * Ambos modos exponen exactamente las mismas funciones.
 */
import { firebaseConfig, BALANZA_POR_DEFECTO } from './config.js';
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

export function validarApertura(caja, abiertas) {
    if (abiertas.some(t => (t.caja || 1) === caja)) {
        const t = abiertas.find(x => (x.caja || 1) === caja);
        return `La Caja ${caja} ya está abierta por ${t.cajeraNombre}.`;
    }
    if (caja === 2 && !abiertas.some(t => (t.caja || 1) === 1)) {
        return 'La Caja 2 se habilita cuando la Caja 1 esté abierta con su monto inicial.';
    }
    return null;
}

function nuevoTurno(usuario, montoInicial, caja, jornada) {
    return {
        cajeraUid: usuario.uid, cajeraNombre: usuario.nombre, abiertoTs: Date.now(),
        caja, jornada, montoInicial, estado: 'abierto', totales: totalesVacios(), ventas: 0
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
    const [{ initializeApp, deleteApp }, A, F] = await Promise.all([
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

    // Firebase confirma recién cuando llega al servidor; sin internet queda en cola y se envía después
    async function confirmar(lote) {
        const envio = lote.commit();
        const resultado = await Promise.race([
            envio.then(() => 'ok'),
            new Promise(r => setTimeout(() => r('pendiente'), 4000))
        ]);
        if (resultado === 'pendiente') envio.catch(err => console.error('Error al sincronizar:', err));
        return resultado;
    }

    return {
        modo: 'real',

        // ---------- Sesión ----------
        alCambiarSesion(cb) {
            return A.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null));
        },
        entrar: (email, clave) => A.signInWithEmailAndPassword(auth, email, clave),
        salir: () => A.signOut(auth),

        async perfil(cuenta) {
            const snap = await F.getDoc(ref('usuarios', cuenta.uid));
            if (snap.exists()) return { uid: cuenta.uid, ...snap.data() };
            // La primera cuenta que entra al sistema queda como jefa
            const alguno = await F.getDocs(F.query(col('usuarios'), F.limit(1)));
            if (alguno.empty) {
                const datos = { nombre: (cuenta.email || 'Jefa').split('@')[0], email: cuenta.email, rol: 'jefa', activo: true, creadoTs: Date.now() };
                await F.setDoc(ref('usuarios', cuenta.uid), datos);
                return { uid: cuenta.uid, ...datos };
            }
            return null;
        },

        escucharUsuarios(cb) {
            return F.onSnapshot(col('usuarios'), s => cb(s.docs.map(d => ({ uid: d.id, ...d.data() }))));
        },

        async crearUsuario({ nombre, email, clave, rol }) {
            // Se usa una conexión aparte para crear la cuenta sin cerrar la sesión de la jefa
            const app2 = initializeApp(firebaseConfig, 'alta-' + Date.now());
            try {
                const auth2 = A.getAuth(app2);
                const cred = await A.createUserWithEmailAndPassword(auth2, email, clave);
                await F.setDoc(ref('usuarios', cred.user.uid), { nombre, email, rol, activo: true, creadoTs: Date.now() });
                await A.signOut(auth2);
            } finally {
                await deleteApp(app2);
            }
        },

        actualizarUsuario: (uid, cambios) => F.updateDoc(ref('usuarios', uid), cambios),

        // ---------- Productos ----------
        escucharProductos(cb) {
            return F.onSnapshot(col('productos'), s => cb(s.docs.map(d => aProducto(d.id, d.data()))),
                err => { console.error(err); cb(null, err); });
        },

        actualizarProducto: (id, cambios) => F.updateDoc(ref('productos', id), cambios),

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
        async turnoAbierto(uid) {
            const s = await F.getDocs(F.query(col('turnos'), F.where('cajeraUid', '==', uid), F.where('estado', '==', 'abierto'), F.limit(1)));
            return s.empty ? null : { id: s.docs[0].id, ...s.docs[0].data() };
        },

        async abrirTurno(usuario, montoInicial, caja, jornada) {
            const s = await F.getDocs(F.query(col('turnos'), F.where('estado', '==', 'abierto')));
            const problema = validarMontoInicial(montoInicial) || validarApertura(caja, s.docs.map(d => d.data()));
            if (problema) throw new Error(problema);
            const datos = nuevoTurno(usuario, montoInicial, caja, jornada);
            const r = await F.addDoc(col('turnos'), datos);
            return { id: r.id, ...datos };
        },

        escucharTurno(id, cb) {
            return F.onSnapshot(ref('turnos', id), d => cb(d.exists() ? { id: d.id, ...d.data() } : null));
        },

        cerrarTurno: (id, datos) => F.updateDoc(ref('turnos', id), { ...datos, estado: 'cerrado', cerradoTs: Date.now() }),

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

        // ---------- Configuración ----------
        async leerConfig() {
            const s = await F.getDoc(ref('config', 'caja')).catch(() => null);
            return { ...BALANZA_POR_DEFECTO, ...(s && s.exists() ? s.data() : {}) };
        },
        guardarConfig: (cfg) => F.setDoc(ref('config', 'caja'), cfg, { merge: true })
    };
}

/* =====================================================================
 *  MODO DEMOSTRACIÓN (todo en este equipo)
 * ===================================================================== */
function crearApiDemo() {
    const P = 'pos_demo_';
    const subs = {};
    const leer = (k, def) => { try { const v = JSON.parse(localStorage.getItem(P + k)); return v == null ? def : v; } catch (e) { return def; } };
    const guardar = (k, v) => { localStorage.setItem(P + k, JSON.stringify(v)); (subs[k] || []).forEach(fn => fn()); };
    const escuchar = (k, fn) => { (subs[k] = subs[k] || []).push(fn); fn(); return () => { subs[k] = subs[k].filter(f => f !== fn); }; };
    const nuevoId = () => Math.random().toString(36).slice(2, 10);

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

    const USUARIO_DEMO = { uid: 'demo-jefa', email: 'jefa@demo', nombre: 'Jefa (demo)', rol: 'jefa', activo: true };
    if (!leer('usuarios', null)) guardar('usuarios', [USUARIO_DEMO, { uid: 'demo-cajera', email: 'cajera@demo', nombre: 'Cajera (demo)', rol: 'cajera', activo: true }]);

    return {
        modo: 'demo',

        alCambiarSesion(cb) {
            return escuchar('sesion', () => {
                const uid = leer('sesion', null);
                cb(uid ? { uid, email: (leer('usuarios', []).find(u => u.uid === uid) || {}).email } : null);
            });
        },
        async entrar(email) {
            const u = leer('usuarios', []).find(x => x.email === email) || USUARIO_DEMO;
            guardar('sesion', u.uid);
        },
        async salir() { guardar('sesion', null); },
        async perfil(cuenta) { return leer('usuarios', []).find(u => u.uid === cuenta.uid) || null; },
        escucharUsuarios: (cb) => escuchar('usuarios', () => cb(leer('usuarios', []))),
        async crearUsuario({ nombre, email, rol }) {
            const lista = leer('usuarios', []);
            lista.push({ uid: nuevoId(), nombre, email, rol, activo: true, creadoTs: Date.now() });
            guardar('usuarios', lista);
        },
        async actualizarUsuario(uid, cambios) {
            const lista = leer('usuarios', []);
            Object.assign(lista.find(u => u.uid === uid) || {}, cambios);
            guardar('usuarios', lista);
        },

        escucharProductos: (cb) => escuchar('productos', () => cb(productos())),
        async actualizarProducto(id, cambios) { modificarProducto(id, p => Object.assign(p, cambios)); },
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

        async turnoAbierto(uid) { return leer('turnos', []).find(t => t.cajeraUid === uid && t.estado === 'abierto') || null; },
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

        async leerConfig() { return { ...BALANZA_POR_DEFECTO, ...leer('config', {}) }; },
        async guardarConfig(cfg) { guardar('config', { ...leer('config', {}), ...cfg }); }
    };
}

export async function crearApi() {
    return MODO_DEMO ? crearApiDemo() : crearApiFirebase();
}
