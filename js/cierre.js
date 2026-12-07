// Cierre de caja: cuadre del efectivo contado y de las máquinas de tarjeta
import { estado } from './estado.js';
import { $, pesos, parsePrecio, aviso, abrirModal, cerrarModal, hora, fechaLarga, textoCaja, efectivoEnCaja } from './util.js';
import { retirosPendientes } from './retiros.js';

function diferenciaTexto(el, esperado, valor) {
    if (valor == null) { el.textContent = ''; el.className = 'diferencia'; return null; }
    const dif = valor - esperado;
    el.className = 'diferencia ' + (dif === 0 ? 'cuadra' : dif > 0 ? 'sobra' : 'falta');
    el.textContent = dif === 0 ? 'Cuadra' : dif > 0 ? `Sobran ${pesos(dif)}` : `Faltan ${pesos(-dif)}`;
    return dif;
}

function recalcular() {
    const t = estado.turno;
    if (!t) return;
    const esperado = efectivoEnCaja(t);
    diferenciaTexto($('#cierre-dif-efectivo'), esperado, parsePrecio($('#cierre-contado').value));
    diferenciaTexto($('#cierre-dif-debito'), t.totales.debito, parsePrecio($('#cierre-maq-debito').value));
}

function abrirCierre() {
    const t = estado.turno;
    if (!t) { aviso('No hay una caja abierta', 'error'); return; }
    // No se cierra mientras un retiro espera la foto de la boleta
    const pendientes = retirosPendientes();
    if (pendientes.length) {
        aviso(pendientes.length === 1
            ? 'Hay un retiro esperando la foto del celular. Envíala (o anula el retiro) antes de cerrar la caja.'
            : `Hay ${pendientes.length} retiros esperando la foto del celular. Envíalas (o anula los retiros) antes de cerrar la caja.`, 'error');
        return;
    }
    const total = t.totales.efectivo + t.totales.debito + t.totales.credito;
    $('#cierre-titulo').textContent = `Cerrar ${textoCaja(t)}`;
    $('#cierre-sub').textContent = `${t.cajeraNombre} · ${fechaLarga(t.abiertoTs)} · abierta a las ${hora(t.abiertoTs)}`;
    $('#cierre-inicial').textContent = pesos(t.montoInicial);
    $('#cierre-efectivo').textContent = pesos(t.totales.efectivo);
    $('#cierre-debito').textContent = pesos(t.totales.debito);
    $('#cierre-total').textContent = pesos(total);
    $('#cierre-cantidad').textContent = t.ventas;
    $('#cierre-retiros').textContent = t.retiros ? '-' + pesos(t.retiros) : pesos(0);
    $('#cierre-esperado').textContent = pesos(efectivoEnCaja(t));
    ['#cierre-contado', '#cierre-maq-debito', '#cierre-notas'].forEach(s => { $(s).value = ''; });
    recalcular();
    abrirModal('modal-cierre');
}

export function iniciarCierre() {
    $('#btn-cerrar-caja').addEventListener('click', abrirCierre);

    ['#cierre-contado', '#cierre-maq-debito'].forEach(s => {
        $(s).addEventListener('input', (e) => {
            const n = parsePrecio(e.target.value);
            e.target.value = n != null ? n.toLocaleString('es-CL') : '';
            recalcular();
        });
    });

    $('#form-cierre').addEventListener('submit', async (e) => {
        e.preventDefault();
        const t = estado.turno;
        if (!t) return;
        const contado = parsePrecio($('#cierre-contado').value);
        if (contado == null) { aviso('Escribe el efectivo contado', 'error'); return; }
        if (retirosPendientes().length) { aviso('Hay retiros esperando la foto del celular.', 'error'); return; }
        const maqDebito = parsePrecio($('#cierre-maq-debito').value);
        const esperado = efectivoEnCaja(t);
        const dif = contado - esperado;
        const textoDif = dif === 0 ? 'La caja cuadra.' : dif > 0 ? `Sobran ${pesos(dif)}.` : `Faltan ${pesos(-dif)}.`;
        if (!confirm(`¿Cerrar la caja?\n\nEfectivo contado: ${pesos(contado)}\nDebería haber: ${pesos(esperado)}\n${textoDif}`)) return;

        try {
            await estado.api.cerrarTurno(t.id, {
                efectivoEsperado: esperado,
                efectivoContado: contado,
                diferenciaEfectivo: dif,
                maquinaDebito: maqDebito,
                diferenciaDebito: maqDebito == null ? null : maqDebito - t.totales.debito,
                totalVendido: t.totales.efectivo + t.totales.debito + t.totales.credito,
                totalRetiros: t.retiros || 0,
                notas: $('#cierre-notas').value.trim(),
                cerradoPor: estado.usuario.nombre
            });
            cerrarModal('modal-cierre');
            aviso(`Caja cerrada. ${textoDif}`, dif === 0 ? 'ok' : 'info');
        } catch (err) {
            console.error(err);
            aviso('No se pudo cerrar la caja: ' + (err.code || err.message), 'error');
        }
    });
}
