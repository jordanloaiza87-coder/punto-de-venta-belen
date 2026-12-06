// Panel de la jefa: resumen del día, ventas, cierres de caja, stock, equipo y balanza
import { estado, esJefa } from './estado.js';
import { STOCK_MINIMO_POR_DEFECTO } from './config.js';
import { leerCodigoBalanza } from './balanza.js';
import {
    $, $$, esc, pesos, kg, hora, fechaHora, fechaLarga, inicioDia, fechaInput, desdeFechaInput,
    normalizar, parseStock, aviso, abrirModal, cerrarModal, METODOS, totalesVacios, cantidadTexto, textoCaja
} from './util.js';

const DIA = 24 * 60 * 60 * 1000;
let diaSeleccionado = inicioDia();
let ventas = [];
let cierres = [];
let turnosAbiertos = [];
let usuarios = [];
let subs = { ventas: null, cierres: null, turnos: null, usuarios: null };
let iniciado = false;
let tabActiva = 'resumen';

const minimoDe = (p) => (p.stockMinimo != null ? p.stockMinimo : STOCK_MINIMO_POR_DEFECTO);
const ventasValidas = () => ventas.filter(v => !v.anulada);

// ---------- Suscripciones ----------
function suscribirDia() {
    if (subs.ventas) subs.ventas();
    if (subs.cierres) subs.cierres();
    const desde = diaSeleccionado, hasta = diaSeleccionado + DIA;
    subs.ventas = estado.api.escucharVentas(desde, hasta, (lista) => { ventas = lista; pintarTodo(); });
    subs.cierres = estado.api.escucharCierres(desde, hasta, (lista) => { cierres = lista; pintarCierres(); });
}

export function mostrarPanel() {
    if (!esJefa()) return;
    if (!iniciado) {
        iniciado = true;
        $('#panel-fecha').value = fechaInput(diaSeleccionado);
        suscribirDia();
        subs.turnos = estado.api.escucharTurnosAbiertos((lista) => { turnosAbiertos = lista; pintarTurnos(); pintarCierres(); });
        subs.usuarios = estado.api.escucharUsuarios((lista) => { usuarios = lista; pintarUsuarios(); });
        cargarAjustes();
    }
    pintarTodo();
}

// ---------- Resumen ----------
function pintarTodo() {
    if (!iniciado) return;
    pintarResumen();
    pintarVentas();
    pintarStock();
}

function pintarResumen() {
    const validas = ventasValidas();
    const tot = totalesVacios();
    validas.forEach(v => { tot[v.metodo] = (tot[v.metodo] || 0) + v.total; });
    const total = tot.efectivo + tot.debito + tot.credito;
    $('#res-total').textContent = pesos(total);
    $('#res-cantidad').textContent = `${validas.length} ${validas.length === 1 ? 'venta' : 'ventas'} · ${fechaLarga(diaSeleccionado)}`;
    $('#res-efectivo').textContent = pesos(tot.efectivo);
    $('#res-debito').textContent = pesos(tot.debito);
    $('#res-credito').textContent = pesos(tot.credito);
    $('#res-promedio').textContent = pesos(validas.length ? total / validas.length : 0);

    // Más vendidos
    const porProd = {};
    validas.forEach(v => v.items.forEach(it => {
        const k = it.id;
        porProd[k] = porProd[k] || { nombre: it.nombre, porPeso: it.porPeso, cantidad: 0, monto: 0 };
        porProd[k].cantidad += it.cantidad;
        porProd[k].monto += it.subtotal;
    }));
    const top = Object.values(porProd).sort((a, b) => b.monto - a.monto).slice(0, 8);
    $('#res-top').innerHTML = top.length
        ? top.map(p => `<li><span>${esc(p.nombre)}</span><small>${p.porPeso ? kg(p.cantidad) : p.cantidad + ' u'}</small><b>${pesos(p.monto)}</b></li>`).join('')
        : '<li class="vacio">Todavía no hay ventas este día.</li>';

    // Stock bajo
    const bajos = estado.productos.filter(p => p.stock !== null && p.stock <= minimoDe(p)).sort((a, b) => a.stock - b.stock);
    $('#res-stock-bajo').innerHTML = bajos.length
        ? bajos.slice(0, 12).map(p => `<li><span>${esc(p.nombre)}</span><b class="${p.stock <= 0 ? 'rojo' : 'naranjo'}">${p.porPeso ? kg(p.stock) : p.stock}</b></li>`).join('')
            + (bajos.length > 12 ? `<li class="vacio">y ${bajos.length - 12} más en la pestaña Stock</li>` : '')
        : '<li class="vacio">Todo con stock suficiente 👍</li>';
}

function pintarTurnos() {
    $('#res-turnos').innerHTML = turnosAbiertos.length
        ? [...turnosAbiertos].sort((a, b) => (a.caja || 1) - (b.caja || 1)).map(t => {
            const total = t.totales.efectivo + t.totales.debito + t.totales.credito;
            return `<div class="turno-card">
                <div><b>${esc(textoCaja(t))}</b><small>${esc(t.cajeraNombre)} · desde ${fechaHora(t.abiertoTs)}</small></div>
                <div class="turno-datos">
                    <span>${t.ventas} ventas</span>
                    <span>Total <b>${pesos(total)}</b></span>
                    <span>Efectivo en caja <b>${pesos(t.montoInicial + t.totales.efectivo)}</b></span>
                </div>
            </div>`;
        }).join('')
        : '<p class="vacio">No hay cajas abiertas.</p>';
}

// ---------- Ventas ----------
function pintarVentas() {
    const filtro = $('#filtro-metodo').value;
    const lista = ventas.filter(v => !filtro || v.metodo === filtro);
    $('#tabla-ventas').innerHTML = lista.length
        ? lista.map(v => `
            <tr class="${v.anulada ? 'anulada' : ''}" data-id="${esc(v.id)}">
                <td>${hora(v.ts)}</td>
                <td><span class="caja-tag">Caja ${v.caja || 1}</span></td>
                <td>${esc(v.cajeraNombre)}</td>
                <td class="productos-celda">${esc(v.items.map(it => it.nombre).join(', '))}</td>
                <td><span class="pago pago-${v.metodo}">${METODOS[v.metodo].nombre}</span>${v.anulada ? ' <span class="pago anulada-tag">Anulada</span>' : ''}</td>
                <td class="num"><b>${pesos(v.total)}</b></td>
                <td><button type="button" class="btn-link" data-ver="${esc(v.id)}">Ver</button></td>
            </tr>`).join('')
        : '<tr><td colspan="7" class="vacio">No hay ventas para mostrar.</td></tr>';
}

function verVenta(id) {
    const v = ventas.find(x => x.id === id);
    if (!v) return;
    $('#venta-detalle').innerHTML = `
        <h2>Venta de las ${hora(v.ts)}</h2>
        <p class="ayuda">${esc(textoCaja(v))} · ${esc(v.cajeraNombre)} · ${fechaLarga(v.ts)} · ${METODOS[v.metodo].nombre}</p>
        ${v.anulada ? `<p class="aviso-anulada">Anulada por ${esc(v.anuladaPor || '')} a las ${hora(v.anuladaTs)}</p>` : ''}
        <table class="tabla tabla-detalle">
            <tbody>
                ${v.items.map(it => `<tr><td>${esc(it.nombre)}</td><td>${cantidadTexto(it)}</td><td class="num">${pesos(it.subtotal)}</td></tr>`).join('')}
                <tr class="fila-total"><td colspan="2">Total</td><td class="num">${pesos(v.total)}</td></tr>
                ${v.metodo === 'efectivo' ? `<tr><td colspan="2">Recibió / vuelto</td><td class="num">${pesos(v.recibido)} / ${pesos(v.vuelto)}</td></tr>` : ''}
            </tbody>
        </table>
        ${!v.anulada ? '<button type="button" id="btn-anular" class="btn btn-peligro">Anular venta (devuelve el stock)</button>' : ''}`;
    const btn = $('#btn-anular');
    if (btn) btn.addEventListener('click', async () => {
        const cajaAbierta = turnosAbiertos.some(t => t.id === v.turnoId);
        const mensaje = cajaAbierta
            ? `¿Anular esta venta de ${pesos(v.total)}? Se descuenta de la caja de ${v.cajeraNombre} y se devuelve el stock.`
            : `¿Anular esta venta de ${pesos(v.total)}? Se devuelve el stock. Esa caja ya se cerró, así que su cuadre no cambia.`;
        if (!confirm(mensaje)) return;
        try {
            await estado.api.anularVenta(v, estado.porId, estado.usuario, cajaAbierta);
            cerrarModal('modal-venta');
            aviso('Venta anulada');
        } catch (err) {
            console.error(err);
            aviso('No se pudo anular: ' + (err.code || err.message), 'error');
        }
    });
    abrirModal('modal-venta');
}

// ---------- Cierres ----------
function difHtml(valor) {
    if (valor == null) return '<span class="dif-na">—</span>';
    if (valor === 0) return '<span class="dif cuadra">✓ Cuadra</span>';
    return valor > 0 ? `<span class="dif sobra">Sobran ${pesos(valor)}</span>` : `<span class="dif falta">Faltan ${pesos(-valor)}</span>`;
}

const totalDe = (t) => t.totales.efectivo + t.totales.debito + t.totales.credito;

// Tarjeta de una caja: cerrada (con su cuadre) o todavía abierta
function tarjetaCaja(c) {
    const abierta = c.estado !== 'cerrado';
    const encabezado = `
        <header>
            <div>
                <b>Caja ${c.caja || 1}</b>${abierta ? ' <span class="en-curso">En curso, sin cerrar</span>' : ''}
                <small>${esc(c.cajeraNombre)} · de ${hora(c.abiertoTs)} a ${abierta ? 'ahora' : hora(c.cerradoTs)}${c.cerradoPor && c.cerradoPor !== c.cajeraNombre ? ' · cerró ' + esc(c.cerradoPor) : ''}</small>
            </div>
            <strong>${pesos(totalDe(c))}</strong>
        </header>
        <div class="cierre-grid">
            <div><span>Ventas</span><b>${c.ventas}</b></div>
            <div><span>💵 Efectivo</span><b>${pesos(c.totales.efectivo)}</b></div>
            <div><span>💳 Débito</span><b>${pesos(c.totales.debito)}</b></div>
            <div><span>💳 Crédito</span><b>${pesos(c.totales.credito)}</b></div>
        </div>`;
    if (abierta) {
        return `<article class="cierre-card abierta">${encabezado}
            <p class="ayuda">Efectivo que debería haber ahora: inicial ${pesos(c.montoInicial)} + ventas = <b>${pesos(c.montoInicial + c.totales.efectivo)}</b></p>
        </article>`;
    }
    return `<article class="cierre-card ${c.diferenciaEfectivo === 0 ? '' : 'con-diferencia'}">${encabezado}
        <table class="tabla-cuadre">
            <tr><td>Efectivo: inicial ${pesos(c.montoInicial)} + ventas = debía haber <b>${pesos(c.efectivoEsperado)}</b>, se contó <b>${pesos(c.efectivoContado)}</b></td><td>${difHtml(c.diferenciaEfectivo)}</td></tr>
            <tr><td>Débito según máquina${c.maquinaDebito != null ? ': ' + pesos(c.maquinaDebito) : ' (no anotado)'}</td><td>${difHtml(c.diferenciaDebito)}</td></tr>
            <tr><td>Crédito según máquina${c.maquinaCredito != null ? ': ' + pesos(c.maquinaCredito) : ' (no anotado)'}</td><td>${difHtml(c.diferenciaCredito)}</td></tr>
        </table>
        ${c.notas ? `<p class="cierre-notas">📝 ${esc(c.notas)}</p>` : ''}
    </article>`;
}

// Suma de varias cajas: ventas, montos por medio de pago y diferencia de efectivo de las ya cerradas
function sumarCajas(lista) {
    const s = { ventas: 0, ...totalesVacios(), total: 0, diferencia: 0, cerradas: 0 };
    lista.forEach(c => {
        s.ventas += c.ventas;
        s.efectivo += c.totales.efectivo;
        s.debito += c.totales.debito;
        s.credito += c.totales.credito;
        if (c.estado === 'cerrado') { s.cerradas++; s.diferencia += c.diferenciaEfectivo || 0; }
    });
    s.total = s.efectivo + s.debito + s.credito;
    return s;
}

function resumenHtml(s, clase) {
    return `<div class="resumen-turno ${clase || ''}">
        <div><span>Ventas</span><b>${s.ventas}</b></div>
        <div><span>💵 Efectivo</span><b>${pesos(s.efectivo)}</b></div>
        <div><span>💳 Débito</span><b>${pesos(s.debito)}</b></div>
        <div><span>💳 Crédito</span><b>${pesos(s.credito)}</b></div>
        <div class="resumen-total"><span>Total</span><b>${pesos(s.total)}</b></div>
        <div><span>Cuadre efectivo</span>${s.cerradas ? difHtml(s.diferencia) : '<span class="dif-na">sin cierres</span>'}</div>
    </div>`;
}

function pintarCierres() {
    $('#titulo-cierres').textContent = `Cierres de caja · ${fechaLarga(diaSeleccionado)}`;
    const desde = diaSeleccionado, hasta = diaSeleccionado + DIA;
    // Cajas cerradas de ese día + las que siguen abiertas desde ese día
    const delDia = [
        ...cierres,
        ...turnosAbiertos.filter(t => t.abiertoTs >= desde && t.abiertoTs < hasta)
    ].sort((a, b) => (a.caja || 1) - (b.caja || 1) || a.abiertoTs - b.abiertoTs);

    if (!delDia.length) {
        $('#lista-cierres').innerHTML = '<p class="vacio">No hubo cajas abiertas este día.</p>';
        return;
    }

    const turnos = [
        { clave: 'mañana', titulo: '🌅 Turno mañana' },
        { clave: 'tarde', titulo: '🌇 Turno tarde' },
        { clave: '', titulo: 'Sin turno indicado' }
    ];
    const secciones = turnos.map(({ clave, titulo }) => {
        const cajas = delDia.filter(c => (c.jornada || '') === clave);
        if (!cajas.length) return clave ? `
            <section class="bloque-turno vacio-turno">
                <h4>${titulo}</h4>
                <p class="vacio">No se abrió caja en este turno.</p>
            </section>` : '';
        return `
            <section class="bloque-turno">
                <h4>${titulo}</h4>
                ${resumenHtml(sumarCajas(cajas))}
                <div class="cajas-turno">${cajas.map(tarjetaCaja).join('')}</div>
            </section>`;
    }).join('');

    $('#lista-cierres').innerHTML = `
        <section class="bloque-dia">
            <h4>Total del día (las dos cajas, mañana y tarde)</h4>
            ${resumenHtml(sumarCajas(delDia), 'dia')}
        </section>
        ${secciones}`;
}

// ---------- Stock ----------
let productoEditando = null;
let tipoMovimiento = 'ingreso';

function pintarStock() {
    const q = normalizar($('#stock-buscar').value);
    const filtro = $('#stock-filtro').value;
    let lista = estado.productos;
    if (q) lista = lista.filter(p => normalizar(`${p.nombre} ${p.categoria} ${p.codigos.join(' ')} ${p.plu}`).includes(q));
    if (filtro === 'bajo') lista = lista.filter(p => p.stock !== null && p.stock <= minimoDe(p));
    if (filtro === 'sin-control') lista = lista.filter(p => p.stock === null);
    if (filtro === 'peso') lista = lista.filter(p => p.porPeso);
    $('#tabla-stock').innerHTML = lista.length
        ? lista.map(p => {
            const clase = p.stock === null ? 'sin' : p.stock <= 0 ? 'rojo' : p.stock <= minimoDe(p) ? 'naranjo' : 'verde';
            const stockTxt = p.stock === null ? 'No se controla' : (p.porPeso ? kg(p.stock) : p.stock);
            return `<tr>
                <td><b>${esc(p.nombre)}</b>${p.plu ? `<small class="plu">PLU ${esc(p.plu)}</small>` : ''}</td>
                <td><small>${esc(p.categoria)}</small></td>
                <td class="num">${p.precio == null ? '—' : pesos(p.precio)}${p.porPeso ? '<small>/kg</small>' : ''}</td>
                <td class="num"><span class="stock-pill ${clase}">${stockTxt}</span></td>
                <td>${p.porPeso ? '⚖️ Sí' : ''}</td>
                <td><button type="button" class="btn btn-borde btn-chico" data-stock="${esc(p.id)}">Stock</button></td>
            </tr>`;
        }).join('')
        : '<tr><td colspan="6" class="vacio">No hay productos para mostrar.</td></tr>';
}

function abrirStock(id) {
    const p = estado.porId[id];
    if (!p) return;
    productoEditando = p;
    $('#stock-titulo').textContent = p.nombre;
    $('#stock-producto').textContent = p.stock === null
        ? 'Este producto todavía no lleva control de stock. Anota cuántos hay para empezar.'
        : `Stock actual: ${p.porPeso ? kg(p.stock) : p.stock}`;
    $('#stock-cantidad').value = '';
    $('#stock-minimo').value = p.stockMinimo != null ? p.stockMinimo : '';
    $('#stock-minimo').placeholder = String(STOCK_MINIMO_POR_DEFECTO);
    $('#stock-plu').value = p.plu || '';
    $('#stock-por-peso').checked = p.porPeso;
    elegirTipo(p.stock === null ? 'ajuste' : 'ingreso');
    abrirModal('modal-stock');
}

function elegirTipo(tipo) {
    tipoMovimiento = tipo;
    $$('#modal-stock .metodo').forEach(b => b.classList.toggle('activo', b.dataset.tipo === tipo));
    const porKilo = $('#stock-por-peso').checked;
    $('#stock-etiqueta').textContent = tipo === 'ingreso'
        ? `Cantidad que llegó${porKilo ? ' (kg)' : ''}`
        : `Cantidad real contada${porKilo ? ' (kg)' : ''}`;
    previsualizarStock();
}

function cantidadIngresada() {
    const v = parseStock($('#stock-cantidad').value);
    return v;
}

function previsualizarStock() {
    const p = productoEditando;
    if (!p) return;
    const cant = cantidadIngresada();
    if (cant == null) { $('#stock-resultado').textContent = ''; return; }
    const actual = p.stock || 0;
    const nuevo = tipoMovimiento === 'ingreso' ? actual + cant : cant;
    $('#stock-resultado').textContent = `Quedará con ${Math.round(nuevo * 1000) / 1000}`;
}

async function guardarStock(e) {
    e.preventDefault();
    const p = productoEditando;
    if (!p) return;
    try {
        const cambios = {};
        const minimo = $('#stock-minimo').value === '' ? null : Number($('#stock-minimo').value);
        if (minimo !== p.stockMinimo) cambios.stockMinimo = minimo;
        const plu = $('#stock-plu').value.trim();
        if (plu !== (p.plu || '')) {
            const otro = plu && estado.porPlu[String(Number(plu))];
            if (otro && otro.id !== p.id) { aviso(`El PLU ${plu} ya lo usa "${otro.nombre}"`, 'error'); return; }
            cambios.plu = plu;
        }
        const porPeso = $('#stock-por-peso').checked;
        if (porPeso !== p.porPeso) cambios.ventaPorPeso = porPeso;
        if (Object.keys(cambios).length) await estado.api.actualizarProducto(p.id, cambios);

        const cant = cantidadIngresada();
        if (cant != null) {
            const actual = p.stock || 0;
            const cambio = tipoMovimiento === 'ingreso' ? cant : cant - actual;
            if (cambio !== 0 || p.stock === null) {
                // si el producto aún no tenía control de stock, la cantidad pasa a ser su stock inicial
                await estado.api.moverStock(p, p.stock === null ? cant : cambio,
                    tipoMovimiento === 'ingreso' ? 'ingreso' : 'ajuste', estado.usuario);
            }
        }
        cerrarModal('modal-stock');
        aviso('Guardado');
    } catch (err) {
        console.error(err);
        aviso('No se pudo guardar: ' + (err.code || err.message), 'error');
    }
}

// ---------- Equipo ----------
function pintarUsuarios() {
    const yo = estado.usuario ? estado.usuario.uid : '';
    $('#lista-usuarios').innerHTML = usuarios
        .sort((a, b) => (a.rol === b.rol ? (a.nombre || '').localeCompare(b.nombre || '', 'es') : a.rol === 'jefa' ? -1 : 1))
        .map(u => `
            <div class="usuario-card ${u.activo === false ? 'inactivo' : ''}">
                <div class="usuario-avatar">${esc((u.nombre || '?').charAt(0).toUpperCase())}</div>
                <div class="usuario-info"><b>${esc(u.nombre)}</b><small>${esc(u.email || '')}</small></div>
                <select data-rol="${esc(u.uid)}" ${u.uid === yo ? 'disabled title="No puedes cambiar tu propio rol"' : ''}>
                    <option value="cajera" ${u.rol === 'cajera' ? 'selected' : ''}>Cajera</option>
                    <option value="jefa" ${u.rol === 'jefa' ? 'selected' : ''}>Jefa</option>
                </select>
                ${u.uid === yo ? '<span class="tu">Tú</span>' : `<button type="button" class="btn btn-chico ${u.activo === false ? 'btn-primario' : 'btn-borde'}" data-activo="${esc(u.uid)}">${u.activo === false ? 'Reactivar' : 'Quitar acceso'}</button>`}
            </div>`).join('') || '<p class="vacio">Sin personas registradas.</p>';
}

// ---------- Balanza ----------
function cargarAjustes() {
    const c = estado.config;
    $('#cfg-modo').value = c.modo;
    $('#cfg-baudios').value = String(c.baudios);
    $('#cfg-plu-inicio').value = c.pluInicio + 1;
    $('#cfg-plu-largo').value = c.pluLargo;
    $('#cfg-valor-inicio').value = c.valorInicio + 1;
    $('#cfg-valor-largo').value = c.valorLargo;
}

function leerAjustesFormulario() {
    return {
        modo: $('#cfg-modo').value,
        baudios: Number($('#cfg-baudios').value),
        pluInicio: Number($('#cfg-plu-inicio').value) - 1,
        pluLargo: Number($('#cfg-plu-largo').value),
        valorInicio: Number($('#cfg-valor-inicio').value) - 1,
        valorLargo: Number($('#cfg-valor-largo').value)
    };
}

function probarCodigo() {
    const codigo = $('#cfg-probar').value.trim();
    const res = $('#cfg-resultado');
    if (!codigo) { res.textContent = ''; return; }
    const r = leerCodigoBalanza(codigo, leerAjustesFormulario());
    if (!r) { res.textContent = 'No es un código de balanza (debe tener 13 dígitos y empezar con 2).'; return; }
    const prod = estado.porPlu[String(Number(r.plu))];
    res.innerHTML = `PLU <b>${esc(r.plu)}</b> → ${prod ? `<b>${esc(prod.nombre)}</b>` : 'ningún producto tiene ese PLU todavía'} · ` +
        (r.pesoKg != null ? `peso <b>${kg(r.pesoKg)}</b>${prod && prod.precio ? ` = ${pesos(prod.precio * r.pesoKg)}` : ''}` : `precio <b>${pesos(r.precio)}</b>`);
}

// ---------- Inicio ----------
export function iniciarPanel() {
    $$('.tab').forEach(t => t.addEventListener('click', () => {
        tabActiva = t.dataset.tab;
        $$('.tab').forEach(x => x.classList.toggle('activo', x === t));
        $$('.tab-contenido').forEach(c => c.classList.toggle('activo', c.dataset.tab === tabActiva));
    }));

    $('#panel-fecha').addEventListener('change', (e) => {
        if (!e.target.value) return;
        diaSeleccionado = desdeFechaInput(e.target.value);
        suscribirDia();
    });

    $('#filtro-metodo').addEventListener('change', pintarVentas);
    $('#tabla-ventas').addEventListener('click', (e) => {
        const b = e.target.closest('[data-ver]');
        if (b) verVenta(b.dataset.ver);
    });

    $('#stock-buscar').addEventListener('input', pintarStock);
    $('#stock-filtro').addEventListener('change', pintarStock);
    $('#tabla-stock').addEventListener('click', (e) => {
        const b = e.target.closest('[data-stock]');
        if (b) abrirStock(b.dataset.stock);
    });
    $$('#modal-stock .metodo').forEach(b => b.addEventListener('click', () => elegirTipo(b.dataset.tipo)));
    $('#stock-cantidad').addEventListener('input', previsualizarStock);
    $('#stock-por-peso').addEventListener('change', () => elegirTipo(tipoMovimiento));
    $('#form-stock').addEventListener('submit', guardarStock);

    // Equipo
    $('#btn-nuevo-usuario').addEventListener('click', () => {
        ['#usuario-nombre', '#usuario-email', '#usuario-clave'].forEach(s => { $(s).value = ''; });
        $('#usuario-rol').value = 'cajera';
        abrirModal('modal-usuario');
    });
    $('#form-usuario').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = e.submitter;
        if (btn) btn.disabled = true;
        try {
            await estado.api.crearUsuario({
                nombre: $('#usuario-nombre').value.trim(),
                email: $('#usuario-email').value.trim(),
                clave: $('#usuario-clave').value,
                rol: $('#usuario-rol').value
            });
            cerrarModal('modal-usuario');
            aviso('Cuenta creada. Ya puede entrar a la caja con ese correo y contraseña.');
        } catch (err) {
            console.error(err);
            const c = err.code || '';
            aviso(c.includes('email-already') ? 'Ese correo ya tiene una cuenta.'
                : c.includes('weak-password') ? 'La contraseña debe tener al menos 6 caracteres.'
                : c.includes('invalid-email') ? 'El correo no es válido.'
                : 'No se pudo crear la cuenta: ' + (c || err.message), 'error');
        } finally {
            if (btn) btn.disabled = false;
        }
    });
    $('#lista-usuarios').addEventListener('change', async (e) => {
        const sel = e.target.closest('[data-rol]');
        if (!sel) return;
        await estado.api.actualizarUsuario(sel.dataset.rol, { rol: sel.value });
        aviso('Rol actualizado');
    });
    $('#lista-usuarios').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-activo]');
        if (!b) return;
        const u = usuarios.find(x => x.uid === b.dataset.activo);
        const activar = u.activo === false;
        if (!activar && !confirm(`¿Quitar el acceso a la caja a ${u.nombre}?`)) return;
        await estado.api.actualizarUsuario(u.uid, { activo: activar });
        aviso(activar ? 'Acceso reactivado' : 'Acceso quitado');
    });

    // Balanza
    $('#cfg-probar').addEventListener('input', probarCodigo);
    ['#cfg-modo', '#cfg-plu-inicio', '#cfg-plu-largo', '#cfg-valor-inicio', '#cfg-valor-largo'].forEach(s => $(s).addEventListener('input', probarCodigo));
    $('#btn-guardar-config').addEventListener('click', async () => {
        const cfg = leerAjustesFormulario();
        try {
            await estado.api.guardarConfig(cfg);
            estado.config = { ...estado.config, ...cfg };
            aviso('Configuración de balanza guardada');
        } catch (err) {
            aviso('No se pudo guardar: ' + (err.code || err.message), 'error');
        }
    });

    estado.alCambiarProductos.push(() => { if (iniciado) { pintarResumen(); pintarStock(); } });
}
