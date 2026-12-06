// Arranque: sesión, roles, apertura de caja, navegación y balanza
import { crearApi, MODO_DEMO } from './datos.js';
import { estado, cargarProductos, esJefa } from './estado.js';
import { balanza } from './balanza.js';
import { $, $$, aviso, abrirModal, cerrarModal, parsePrecio, pesos, kg } from './util.js';
import { iniciarCaja, enfocarBuscador } from './caja.js';
import { iniciarPanel, mostrarPanel } from './panel.js';
import { iniciarCierre } from './cierre.js';

function mostrarVista(id) {
    $$('.vista').forEach(v => v.classList.toggle('activa', v.id === id));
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
    configurarEventos();

    api.alCambiarSesion(async (cuenta) => {
        if (desuscribirProductos) { desuscribirProductos(); desuscribirProductos = null; }
        if (!cuenta) {
            estado.usuario = null;
            estado.turno = null;
            mostrarVista('vista-login');
            setTimeout(() => (MODO_DEMO ? null : $('#login-email').focus()), 50);
            return;
        }
        mostrarVista('vista-cargando');
        try {
            const perfil = await api.perfil(cuenta);
            if (!perfil || perfil.activo === false) {
                await api.salir();
                $('#login-error').textContent = 'Esta cuenta no tiene acceso a la caja. Pídele a la jefa que te agregue en Panel → Equipo.';
                return;
            }
            estado.usuario = perfil;
            estado.config = await api.leerConfig();
            document.body.classList.toggle('rol-jefa', perfil.rol === 'jefa');
            $('#barra-usuario').textContent = `${perfil.nombre} · ${perfil.rol === 'jefa' ? 'Jefa' : 'Cajera'}`;

            desuscribirProductos = api.escucharProductos((lista, err) => {
                if (err) { aviso('No se pudieron cargar los productos. Revisa los permisos de Firebase.', 'error'); return; }
                cargarProductos(lista);
            });

            estado.turno = await api.turnoAbierto(perfil.uid);
            mostrarVista('vista-app');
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
        $('#turno-info').innerHTML = `Caja abierta desde las ${new Date(t.abiertoTs).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })} · ${t.ventas} ventas · ${pesos(total)}`;
        if (t.estado === 'cerrado') {
            estado.turno = null;
            pedirAperturaCaja();
        }
    });
}

function pedirAperturaCaja() {
    $('#turno-info').textContent = 'Caja cerrada';
    $('#abrir-monto').value = '';
    abrirModal('modal-abrir');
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
            $('#login-error').textContent = c.includes('invalid') || c.includes('wrong') || c.includes('not-found')
                ? 'Correo o contraseña incorrectos.'
                : c.includes('too-many') ? 'Demasiados intentos. Espera un momento.' : 'No se pudo entrar. Revisa tu conexión.';
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    $$('[data-demo]').forEach(b => b.addEventListener('click', () => api().entrar(b.dataset.demo)));

    $('#btn-salir').addEventListener('click', async () => {
        if (!confirm('¿Salir de la caja? (La caja queda abierta; para cuadrar usa "Cerrar caja")')) return;
        if (desuscribirTurno) { desuscribirTurno(); desuscribirTurno = null; }
        await api().salir();
    });

    $$('.nav-btn').forEach(b => b.addEventListener('click', () => mostrarPantalla(b.dataset.pantalla)));

    // Abrir caja
    $('#abrir-monto').addEventListener('input', (e) => {
        const n = parsePrecio(e.target.value);
        e.target.value = n ? n.toLocaleString('es-CL') : '';
    });
    $('#form-abrir').addEventListener('submit', async (e) => {
        e.preventDefault();
        const monto = parsePrecio($('#abrir-monto').value) || 0;
        try {
            estado.turno = await api().abrirTurno(estado.usuario, monto);
            cerrarModal('modal-abrir');
            escucharTurno();
            aviso(`Caja abierta con ${pesos(monto)} en efectivo`);
            enfocarBuscador();
        } catch (err) {
            console.error(err);
            aviso('No se pudo abrir la caja: ' + (err.code || err.message), 'error');
        }
    });

    // Cerrar ventanas
    $$('[data-cerrar]').forEach(b => b.addEventListener('click', () => { cerrarModal(b.dataset.cerrar); enfocarBuscador(); }));
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const abierto = $$('.modal.abierto').pop();
        if (abierto && abierto.id !== 'modal-abrir') { cerrarModal(abierto.id); enfocarBuscador(); }
    });

    // Estado de internet
    const pintarRed = () => {
        const el = $('#estado-red');
        el.className = 'estado-red ' + (navigator.onLine ? 'en-linea' : 'sin-red');
        el.textContent = navigator.onLine ? 'En línea' : 'Sin internet: las ventas se guardan y se envían al volver';
    };
    window.addEventListener('online', pintarRed);
    window.addEventListener('offline', pintarRed);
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
    document.querySelector('#vista-cargando p').textContent = 'No se pudo iniciar la caja. Revisa tu conexión a internet y recarga la página.';
});
