// Retiros de efectivo de la caja (pago a proveedores).
// La cajera anota el retiro; queda "esperando foto" hasta que el celular del negocio
// envía la foto de la boleta (app de retiros, repositorio retiros-belen). Recién ahí se descuenta de la caja.
// Con retiros pendientes no se puede cerrar la caja.
import { estado } from './estado.js';
import { validarRetiro } from './datos.js';
import { $, esc, pesos, hora, parsePrecio, aviso, abrirModal, efectivoEnCaja } from './util.js';

let desuscribir = null;
let turnoSeguido = null;
estado.retirosTurno = [];

export const ESTADOS_RETIRO = {
    pendiente: { nombre: 'Esperando foto', clase: 'pendiente' },
    confirmado: { nombre: 'Confirmado', clase: 'confirmado' },
    anulado: { nombre: 'Anulado', clase: 'anulado' }
};

export const retirosPendientes = () => estado.retirosTurno.filter(r => r.estado === 'pendiente');
const montoPendiente = () => retirosPendientes().reduce((a, r) => a + r.monto, 0);

// Escucha en vivo los retiros del turno abierto (o deja de escuchar con null)
export function seguirRetirosDelTurno(turnoId) {
    if (turnoId === turnoSeguido) return;
    if (desuscribir) { desuscribir(); desuscribir = null; }
    turnoSeguido = turnoId;
    estado.retirosTurno = [];
    pintarBoton();
    if (!turnoId) return;
    desuscribir = estado.api.escucharRetirosTurno(turnoId, (lista) => {
        const antes = new Set(retirosPendientes().map(r => r.id));
        estado.retirosTurno = lista;
        // Aviso cuando el celular confirma un retiro
        lista.filter(r => antes.has(r.id) && r.estado === 'confirmado')
            .forEach(r => aviso(`Retiro de ${pesos(r.monto)} (${r.proveedor}) confirmado con foto`));
        pintarBoton();
        pintarLista();
    });
}

function pintarBoton() {
    const n = retirosPendientes().length;
    const marca = $('#retiro-pendientes');
    marca.hidden = n === 0;
    marca.textContent = n;
}

function pintarDisponible() {
    const t = estado.turno;
    $('#retiro-disponible').textContent = t ? pesos(efectivoEnCaja(t)) : '$0';
    const pend = montoPendiente();
    $('#retiro-por-confirmar').hidden = !pend;
    $('#retiro-por-confirmar').textContent = `Esperando foto: ${pesos(pend)} (se descuenta de la caja al confirmarse)`;
}

export function refrescarDisponible() {
    if ($('#modal-retiro').classList.contains('abierto')) pintarDisponible();
}

function pintarLista() {
    pintarDisponible();
    const lista = estado.retirosTurno;
    $('#retiro-lista').innerHTML = lista.length
        ? lista.map(r => {
            const e = ESTADOS_RETIRO[r.estado] || ESTADOS_RETIRO.pendiente;
            return `<li class="retiro-item ${e.clase}">
                <div><b>${esc(r.proveedor)}</b><small>${hora(r.ts)}${r.estado === 'confirmado' && r.fotoTs ? ' · foto a las ' + hora(r.fotoTs) : ''}</small></div>
                <span class="retiro-monto">${pesos(r.monto)}</span>
                <span class="retiro-estado ${e.clase}">${e.nombre}</span>
                ${r.estado === 'pendiente' ? `<button type="button" class="btn-link" data-anular-retiro="${esc(r.id)}">Anular</button>` : '<span></span>'}
            </li>`;
        }).join('')
        : '<li class="vacio">Todavía no hay retiros en este turno.</li>';
}

function abrirRetiro() {
    if (!estado.turno) { aviso('Primero abre la caja', 'error'); return; }
    $('#retiro-monto').value = '';
    $('#retiro-proveedor').value = '';
    $('#retiro-error').textContent = '';
    pintarLista();
    abrirModal('modal-retiro');
}

export function iniciarRetiros() {
    $('#btn-retiro').addEventListener('click', abrirRetiro);

    $('#retiro-monto').addEventListener('input', (e) => {
        const n = parsePrecio(e.target.value);
        e.target.value = n ? n.toLocaleString('es-CL') : '';
    });

    $('#form-retiro').addEventListener('submit', async (e) => {
        e.preventDefault();
        const t = estado.turno;
        if (!t) return;
        const monto = parsePrecio($('#retiro-monto').value) || 0;
        const proveedor = $('#retiro-proveedor').value.trim();
        // Lo que ya está anotado y espera foto no se puede volver a sacar
        const problema = validarRetiro(monto, proveedor, efectivoEnCaja(t) - montoPendiente());
        if (problema) { $('#retiro-error').textContent = problema; return; }
        if (!confirm(`¿Sacar ${pesos(monto)} de la caja para "${proveedor}"?\n\nDespués hay que enviar la foto de la boleta desde el celular del negocio.`)) return;
        const btn = e.submitter;
        if (btn) btn.disabled = true;
        try {
            await estado.api.registrarRetiro(t, estado.usuario, monto, proveedor);
            $('#retiro-monto').value = '';
            $('#retiro-proveedor').value = '';
            $('#retiro-error').textContent = '';
            aviso(`Retiro de ${pesos(monto)} anotado. Se descuenta de la caja cuando llegue la foto desde el celular.`);
        } catch (err) {
            console.error(err);
            $('#retiro-error').textContent = 'No se pudo anotar el retiro: ' + (err.code || err.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    $('#retiro-lista').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-anular-retiro]');
        if (!b) return;
        const r = estado.retirosTurno.find(x => x.id === b.dataset.anularRetiro);
        if (!r || r.estado !== 'pendiente') return;
        if (!confirm(`¿Anular el retiro de ${pesos(r.monto)} (${r.proveedor})?`)) return;
        try {
            await estado.api.anularRetiro(r, estado.usuario);
            aviso('Retiro anulado');
        } catch (err) {
            console.error(err);
            aviso('No se pudo anular: ' + (err.code === 'permission-denied' ? 'el retiro ya fue confirmado con foto.' : (err.code || err.message)), 'error');
        }
    });
}
