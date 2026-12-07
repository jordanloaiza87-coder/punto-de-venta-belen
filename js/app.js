// Arranque: sesión, roles, apertura de caja, navegación y balanza
import { crearApi, MODO_DEMO, validarApertura } from './datos.js';
import { URL_APP_RETIROS } from './config.js';
import { estado, cargarProductos, esJefa } from './estado.js';
import { balanza } from './balanza.js';
import { $, $$, esc, aviso, abrirModal, cerrarModal, parsePrecio, pesos, kg, textoCaja, jornadaSugerida, fechaLarga, hora } from './util.js';
import { iniciarCaja, enfocarBuscador } from './caja.js';
import { iniciarPanel, mostrarPanel } from './panel.js';
import { iniciarCierre } from './cierre.js';
import { iniciarRetiros, seguirRetirosDelTurno, refrescarDisponible } from './retiros.js';

function mostrarVista(id) {
    $$('.vista').forEach(v => v.classList.toggle('activa', v.id === id));
    if (id !== 'vista-cargando' && window.ocultarSplash) window.ocultarSplash();
}

function mostrarPantalla(nombre) {
    if (nombre === 'panel' && !esJefa()) return;
    $$('.pantalla').forEach(p => p.classList.toggle('activa', p.id === 'pantalla-' + nombre));
    $$('.nav-btn').forEach(b => b.classList.toggle('activo', b.dataset.pantalla === nombre));
    document.body.dataset.pantalla = nombre;
    if (nombre === 'caja') enfocarBuscador();
    if (nombre === 'panel') mostrarPanel();
}

// ---------- Inicio ----------
let desuscribirProductos = null;
let desuscribirAbiertas = null;
let cajasAbiertas = [];     // turnos abiertos ahora en cualquier caja
let jornadaElegida = 'mañana';

async function iniciar() {
    estado.api = await crearApi();
    const api = estado.api;

    if (MODO_DEMO) {
        $('#login-real').hidden = true;
        $('#login-demo').hidden = false;
        $('#etiqueta-demo').hidden = false;
    }

    iniciarCaja();
    iniciarPanel();
    iniciarCierre();
    iniciarRetiros();
    configurarEventos();

    api.alCambiarSesion(async (cuenta) => {
        if (desuscribirProductos) { desuscribirProductos(); desuscribirProductos = null; }
        if (desuscribirAbiertas) { desuscribirAbiertas(); desuscribirAbiertas = null; }
        if (!cuenta) {
            estado.usuario = null;
            estado.turno = null;
            seguirRetirosDelTurno(null);
            mostrarVista('vista-login');
            setTimeout(() => (MODO_DEMO ? null : $('#login-email').focus()), 50);
            return;
        }
        mostrarVista('vista-cargando');
        try {
            const perfil = await api.perfil(cuenta);
            if (!perfil) {
                await api.salir();
                $('#login-error').textContent = 'Esta cuenta no tiene acceso a la caja. Solo entran las cuentas Caja 1, Caja 2 y Jefa.';
                return;
            }
            // La cuenta del celular del negocio solo usa la aplicación de retiros
            if (perfil.rol === 'celular') {
                location.href = URL_APP_RETIROS + (MODO_DEMO ? '?demo' : '');
                return;
            }
            estado.usuario = perfil;
            estado.config = await api.leerConfig();
            document.body.classList.toggle('rol-jefa', perfil.rol === 'jefa');
            document.body.classList.toggle('rol-caja', perfil.rol === 'caja');
            $('#barra-usuario').textContent = perfil.rol === 'jefa' ? 'Jefa · Panel' : 'Punto de venta';

            desuscribirProductos = api.escucharProductos((lista, err) => {
                if (err) { aviso('No se pudieron cargar los productos. Revisa los permisos de Firebase.', 'error'); return; }
                cargarProductos(lista);
            });

            // Qué cajas están abiertas ahora (para habilitar la Caja 2 y no abrir dos veces la misma)
            desuscribirAbiertas = api.escucharTurnosAbiertos((lista) => {
                cajasAbiertas = lista;
                if ($('#modal-abrir').classList.contains('abierto')) pintarApertura();
            });

            mostrarVista('vista-app');
            // La jefa solo mira el panel: no abre caja ni vende
            if (perfil.rol === 'jefa') {
                mostrarPantalla('panel');
                return;
            }
            estado.turno = await api.turnoAbierto(perfil.caja);
            mostrarPantalla('caja');
            if (!estado.turno) pedirAperturaCaja();
            else escucharTurno();
        } catch (err) {
            console.error(err);
            mostrarVista('vista-login');
            $('#login-error').textContent = 'No se pudo entrar: ' + (err.code === 'permission-denied'
                ? 'Firebase no da permiso. Hay que actualizar las reglas de seguridad (ver LEEME).'
                : (err.message || err));
        }
    });
}

// ---------- Turno de caja ----------
let desuscribirTurno = null;

function escucharTurno() {
    if (desuscribirTurno) desuscribirTurno();
    desuscribirTurno = estado.api.escucharTurno(estado.turno.id, (t) => {
        if (!t) return;
        estado.turno = t;
        const total = t.totales.efectivo + t.totales.debito + t.totales.credito;
        const retiros = t.retiros ? ` · retiros ${pesos(t.retiros)}` : '';
        $('#turno-info').innerHTML = `${esc(textoCaja(t))} · desde las ${hora(t.abiertoTs)} · ${t.ventas} ventas · ${pesos(total)}${retiros}`;
        refrescarDisponible();
        $('#barra-caja').hidden = false;
        $('#barra-caja').textContent = textoCaja(t);
        if (t.estado === 'cerrado') {
            estado.turno = null;
            seguirRetirosDelTurno(null);
            pedirAperturaCaja();
        }
    });
    seguirRetirosDelTurno(estado.turno.id);
}

function pedirAperturaCaja() {
    $('#turno-info').textContent = 'Caja cerrada';
    $('#barra-caja').hidden = true;
    $('#abrir-monto').value = '';
    $('#abrir-fecha').textContent = fechaLarga(Date.now());
    jornadaElegida = jornadaSugerida();
    abrirModal('modal-abrir');
    pintarApertura();
}

// Cada cuenta abre su propia caja. La Caja 2 espera a que la Caja 1 abra con su monto inicial.
function pintarApertura() {
    const n = estado.usuario && estado.usuario.caja ? estado.usuario.caja : 1;
    const caja1 = cajasAbiertas.find(t => (t.caja || 1) === 1);
    const esCaja2 = n === 2;
    const sinConexion = !navigator.onLine;
    const problema = validarApertura(n, cajasAbiertas, sinConexion);
    $('#abrir-titulo').textContent = `Abrir Caja ${n}`;
    $('#abrir-turno-caja1').hidden = esCaja2;
    // Sin internet la Caja 2 no puede saber si la Caja 1 abrió: puede abrir igual
    const avisoSinRed = esCaja2 && sinConexion && !caja1;
    $('#abrir-turno-caja2').hidden = !avisoSinRed;
    $('#abrir-turno-caja2').textContent = avisoSinRed ? 'Sin internet: no se puede saber si la Caja 1 ya abrió. Puedes abrir esta caja igual; todo se sube al volver la conexión.' : '';
    $('#abrir-aviso').textContent = !problema ? ''
        : esCaja2 && !caja1 ? 'Esperando el monto inicial de la Caja 1. Esta caja se habilita sola cuando la Caja 1 abra.'
        : problema;
    $$('#abrir-jornadas .metodo').forEach(b => b.classList.toggle('activo', b.dataset.jornada === jornadaElegida));
    $('#abrir-monto').disabled = !!problema;
    $('#form-abrir button[type="submit"]').disabled = !!problema;
    if (!problema && $('#modal-abrir').classList.contains('abierto')) setTimeout(() => $('#abrir-monto').focus(), 60);
}

// ---------- Eventos generales ----------
function configurarEventos() {
    const api = () => estado.api;

    $('#form-login').addEventListener('submit', async (e) => {
        e.preventDefault();
        $('#login-error').textContent = '';
        const btn = e.submitter;
        if (btn) btn.disabled = true;
        try {
            await api().entrar($('#login-email').value.trim(), $('#login-clave').value);
        } catch (err) {
            const c = err.code || '';
            $('#login-error').textContent = !navigator.onLine || c.includes('network')
                ? 'Sin internet. Para entrar por primera vez en este equipo se necesita conexión. Si la cuenta ya estaba abierta aquí, no hace falta salir.'
                : c.includes('invalid') || c.includes('wrong') || c.includes('not-found')
                ? 'Correo o contraseña incorrectos.'
                : c.includes('too-many') ? 'Demasiados intentos. Espera un momento.' : 'No se pudo entrar. Revisa tu conexión.';
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    $$('[data-demo]').forEach(b => b.addEventListener('click', () => api().entrar(b.dataset.demo)));

    const salir = async () => {
        const pregunta = estado.turno
            ? '¿Salir de la caja? (La caja queda abierta; para cuadrar usa "Cerrar caja")'
            : '¿Salir?';
        if (!confirm(pregunta)) return;
        if (api().hayPendientes() && !confirm('Hay ventas o cambios guardados en este equipo que todavía no se suben a internet.\n\nSi sales, se subirán recién cuando esta misma cuenta vuelva a entrar en este equipo. Lo mejor es esperar a que vuelva la conexión.\n\n¿Salir igual?')) return;
        if (desuscribirTurno) { desuscribirTurno(); desuscribirTurno = null; }
        await api().salir();
    };
    $('#btn-salir').addEventListener('click', salir);
    $('#btn-abrir-salir').addEventListener('click', () => { cerrarModal('modal-abrir'); salir(); });

    $$('.nav-btn').forEach(b => b.addEventListener('click', () => mostrarPantalla(b.dataset.pantalla)));

    // Abrir caja
    $('#abrir-monto').addEventListener('input', (e) => {
        const n = parsePrecio(e.target.value);
        e.target.value = n ? n.toLocaleString('es-CL') : '';
        if (n > 0) $('#abrir-aviso').textContent = '';
    });
    $$('#abrir-jornadas .metodo').forEach(b => b.addEventListener('click', () => {
        jornadaElegida = b.dataset.jornada; pintarApertura(); $('#abrir-monto').focus();
    }));
    $('#form-abrir').addEventListener('submit', async (e) => {
        e.preventDefault();
        const cajaElegida = estado.usuario.caja;
        const problema = validarApertura(cajaElegida, cajasAbiertas, !navigator.onLine);
        if (problema) { $('#abrir-aviso').textContent = problema; return; }
        const monto = parsePrecio($('#abrir-monto').value) || 0;
        // La caja no puede empezar vacía: tiene que haber sencillo para dar vuelto
        if (monto <= 0) {
            $('#abrir-aviso').textContent = 'Ingresa con cuánto dinero empieza la caja. Debe ser mayor a $0.';
            $('#abrir-monto').focus();
            return;
        }
        const caja1 = cajasAbiertas.find(t => (t.caja || 1) === 1);
        const jornada = cajaElegida === 2 && caja1 ? (caja1.jornada || jornadaElegida) : jornadaElegida;
        try {
            estado.turno = await api().abrirTurno(estado.usuario, monto, cajaElegida, jornada);
            cerrarModal('modal-abrir');
            escucharTurno();
            aviso(`${textoCaja(estado.turno)} abierta con ${pesos(monto)} en efectivo`);
            enfocarBuscador();
        } catch (err) {
            console.error(err);
            $('#abrir-aviso').textContent = err.message && !err.code ? err.message : 'No se pudo abrir la caja: ' + (err.code || err.message);
        }
    });

    // Cerrar ventanas
    $$('[data-cerrar]').forEach(b => b.addEventListener('click', () => { cerrarModal(b.dataset.cerrar); enfocarBuscador(); }));
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const abierto = $$('.modal.abierto').pop();
        if (abierto && abierto.id !== 'modal-abrir') { cerrarModal(abierto.id); enfocarBuscador(); }
    });

    // Estado de internet y cambios por subir
    let pend = { cantidad: 0, anteriores: false };
    const pintarRed = () => {
        const el = $('#estado-red');
        const n = pend.cantidad;
        const cambios = n === 1 ? '1 cambio guardado' : `${n} cambios guardados`;
        if (!navigator.onLine) {
            el.className = 'estado-red sin-red';
            el.textContent = n ? `Sin internet · ${n} por subir` : 'Sin internet';
            el.title = `La caja sigue funcionando. ${n ? cambios + ' en este computador; ' : ''}todo se sube solo cuando vuelva internet. No cierres sesión.`;
        } else if (n || pend.anteriores) {
            el.className = 'estado-red subiendo';
            el.textContent = n ? `Subiendo ${n}...` : 'Subiendo...';
            el.title = 'Se están enviando a internet los cambios hechos sin conexión.';
        } else {
            el.className = 'estado-red en-linea';
            el.textContent = 'En línea';
            el.title = 'Todo está subido a internet.';
        }
    };
    const alCambiarRed = () => {
        pintarRed();
        if ($('#modal-abrir').classList.contains('abierto') && estado.usuario) pintarApertura();
        aviso(navigator.onLine ? 'Volvió internet: subiendo lo guardado' : 'Sin internet: la caja sigue funcionando y guarda todo en este equipo', navigator.onLine ? 'ok' : 'info');
    };
    window.addEventListener('online', alCambiarRed);
    window.addEventListener('offline', alCambiarRed);
    estado.api.alCambiarPendientes((p) => { pend = p; pintarRed(); });
    pintarRed();

    // Balanza
    const pintarBalanza = () => {
        const btn = $('#btn-balanza');
        btn.classList.toggle('conectada', balanza.conectada);
        btn.classList.toggle('estable', balanza.conectada && balanza.estable);
        $('#balanza-texto').textContent = balanza.conectada
            ? (balanza.pesoKg != null ? kg(balanza.pesoKg) : 'Conectada')
            : 'Balanza';
    };
    balanza.alCambiar = (b) => { pintarBalanza(); document.dispatchEvent(new CustomEvent('balanza', { detail: b })); };
    $('#btn-balanza').addEventListener('click', async () => {
        if (balanza.conectada) {
            if (confirm('¿Desconectar la balanza?')) await balanza.desconectar();
            return;
        }
        try {
            await balanza.conectar(estado.config ? estado.config.baudios : 9600);
            aviso('Balanza conectada');
        } catch (err) {
            if (err.name !== 'NotFoundError') aviso(err.message || 'No se pudo conectar la balanza', 'error');
        }
        enfocarBuscador();
    });
    if (!balanza.soportada) $('#btn-balanza').title = 'Para conectar una balanza por cable usa Chrome o Edge en el computador';
}

iniciar().catch(err => {
    console.error(err);
    if (window.mostrarErrorSplash) window.mostrarErrorSplash('No se pudo iniciar la caja. Revisa tu conexión a internet y recarga la página.');
    document.querySelector('#vista-cargando p').textContent = 'No se pudo iniciar la caja. Revisa tu conexión a internet y recarga la página.';
});
