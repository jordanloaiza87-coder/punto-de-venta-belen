// Panel de la jefa: resumen del día, ventas, cierres de caja, stock, equipo y balanza
import { estado, esJefa } from './estado.js';
import { STOCK_MINIMO_POR_DEFECTO } from './config.js';
import { leerCodigoBalanza } from './balanza.js';
import {
    $, $$, esc, pesos, kg, hora, fechaHora, fechaLarga, inicioDia, fechaInput, desdeFechaInput,
    normalizar, parseStock, aviso, abrirModal, cerrarModal, METODOS, totalesVacios, cantidadTexto, textoCaja, soloNumeros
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
    $('#res-debito').textContent = pesos(tot.debito + tot.credito); // ventas antiguas con crédito se suman a tarjeta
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

    // Stock bajo, agrupado por categoría (Tortas, Empanadas, Bebidas...)
    const bajos = estado.productos.filter(p => p.stock !== null && p.stock <= minimoDe(p));
    const porCategoria = {};
    bajos.forEach(p => { (porCategoria[p.categoria] = porCategoria[p.categoria] || []).push(p); });
    const categorias = Object.keys(porCategoria).sort((x, y) => x.localeCompare(y, 'es'));
    $('#res-stock-bajo').innerHTML = categorias.length
        ? categorias.map(cat => {
            const lista = porCategoria[cat].sort((x, y) => x.stock - y.stock || x.nombre.localeCompare(y.nombre, 'es'));
            return `<li class="grupo-stock"><span>${esc(cat)}</span><b>${lista.length}</b></li>` +
                lista.map(p => `<li class="item-stock"><span>${esc(p.nombre)}</span><b class="${p.stock <= 0 ? 'rojo' : 'naranjo'}">${p.porPeso ? kg(p.stock) : p.stock}</b></li>`).join('');
        }).join('')
        : '<li class="vacio">Todo con stock suficiente.</li>';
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
    if (valor === 0) return '<span class="dif cuadra">Cuadra</span>';
    return valor > 0 ? `<span class="dif sobra">Sobran ${pesos(valor)}</span>` : `<span class="dif falta">Faltan ${pesos(-valor)}</span>`;
}

const totalDe = (t) => t.totales.efectivo + t.totales.debito + t.totales.credito;

// Suma de varias cajas (ventas, efectivo, tarjetas y diferencias de las ya cerradas)
function sumarCajas(lista) {
    const s = { ventas: 0, ...totalesVacios(), total: 0, difEfectivo: 0, difTarjetas: 0, cerradas: 0 };
    lista.forEach(c => {
        s.ventas += c.ventas;
        s.efectivo += c.totales.efectivo;
        s.debito += c.totales.debito;
        s.credito += c.totales.credito;
        if (c.estado === 'cerrado') {
            s.cerradas++;
            s.difEfectivo += c.diferenciaEfectivo || 0;
            s.difTarjetas += (c.diferenciaDebito || 0) + (c.diferenciaCredito || 0);
        }
    });
    s.total = s.efectivo + s.debito + s.credito;
    return s;
}

// Celda de débito (si hubo ventas antiguas con crédito, se suman aquí)
const tarjetasHtml = (debito, credito) => `<b>${pesos(debito + (credito || 0))}</b>`;

// Cuadre: efectivo y, si se anotó la máquina, tarjetas
function cuadreHtml(difEfectivo, difTarjetas, conMaquina) {
    let html = difHtml(difEfectivo);
    if (conMaquina && difTarjetas) html += `<small class="cuadre-tarjetas">Tarjetas: ${difTarjetas > 0 ? 'sobran ' + pesos(difTarjetas) : 'faltan ' + pesos(-difTarjetas)}</small>`;
    return html;
}

// Mañana o tarde. Las cajas abiertas antes de existir los turnos se ubican por la hora en que se abrieron.
const jornadaDe = (t) => t.jornada || (new Date(t.abiertoTs).getHours() < 14 ? 'mañana' : 'tarde');

// Junta todas las aperturas de una misma caja en un turno (si se abrió y cerró más de una vez)
function agruparPorCaja(lista) {
    const grupos = {};
    lista.forEach(t => {
        const n = t.caja || 1;
        const g = grupos[n] || (grupos[n] = {
            caja: n, cajeras: [], desde: t.abiertoTs, hasta: 0, abierta: null, aperturas: 0,
            ventas: 0, totales: totalesVacios(), difEfectivo: 0, difTarjetas: 0, cerradas: 0, conMaquina: false, notas: []
        });
        g.aperturas++;
        if (!g.cajeras.includes(t.cajeraNombre)) g.cajeras.push(t.cajeraNombre);
        g.desde = Math.min(g.desde, t.abiertoTs);
        g.ventas += t.ventas;
        g.totales.efectivo += t.totales.efectivo;
        g.totales.debito += t.totales.debito;
        g.totales.credito += t.totales.credito;
        if (t.estado === 'cerrado') {
            g.cerradas++;
            g.hasta = Math.max(g.hasta, t.cerradoTs);
            g.difEfectivo += t.diferenciaEfectivo || 0;
            g.difTarjetas += (t.diferenciaDebito || 0) + (t.diferenciaCredito || 0);
            if (t.maquinaDebito != null || t.maquinaCredito != null) g.conMaquina = true;
        } else {
            g.abierta = t;
        }
        if (t.notas) g.notas.push(t.notas);
    });
    return Object.values(grupos).sort((a, b) => a.caja - b.caja);
}

function filaCaja(g) {
    const total = g.totales.efectivo + g.totales.debito + g.totales.credito;
    const horario = `${hora(g.desde)} a ${g.abierta ? 'ahora' : hora(g.hasta)}`;
    const veces = g.aperturas > 1 ? ` · se abrió ${g.aperturas} veces` : '';
    let cuadre = '';
    if (g.cerradas) cuadre += cuadreHtml(g.difEfectivo, g.difTarjetas, g.conMaquina);
    if (g.abierta) {
        cuadre += `${g.cerradas ? '<br>' : ''}<span class="en-curso">En curso</span><small>Debe haber ${pesos(g.abierta.montoInicial + g.abierta.totales.efectivo)}</small>`;
    }
    return `<tr class="${g.abierta ? 'fila-abierta' : ''}">
        <td><b>Caja ${g.caja}</b><small>${esc(g.cajeras.join(', '))} · ${horario}${veces}</small></td>
        <td class="num">${g.ventas}</td>
        <td class="num"><b>${pesos(g.totales.efectivo)}</b></td>
        <td class="num">${tarjetasHtml(g.totales.debito, g.totales.credito)}</td>
        <td class="num"><b>${pesos(total)}</b></td>
        <td class="cuadre">${cuadre}</td>
    </tr>`;
}

function tablaTurno(turnosDelTurno) {
    const grupos = agruparPorCaja(turnosDelTurno);
    const s = sumarCajas(turnosDelTurno);
    const notas = grupos.flatMap(g => g.notas.map(n => `<p class="cierre-notas"><b>Nota Caja ${g.caja}:</b> ${esc(n)}</p>`)).join('');
    return `
        <div class="tabla-envoltura">
            <table class="tabla tabla-turno">
                <thead><tr><th>Caja</th><th class="num">Ventas</th><th class="num">Efectivo</th><th class="num">Débito</th><th class="num">Total</th><th>Cuadre</th></tr></thead>
                <tbody>${grupos.map(filaCaja).join('')}</tbody>
                ${grupos.length > 1 ? `<tfoot><tr>
                    <td><b>Total de las dos cajas</b></td>
                    <td class="num">${s.ventas}</td>
                    <td class="num"><b>${pesos(s.efectivo)}</b></td>
                    <td class="num">${tarjetasHtml(s.debito, s.credito)}</td>
                    <td class="num"><b>${pesos(s.total)}</b></td>
                    <td class="cuadre">${s.cerradas ? cuadreHtml(s.difEfectivo, s.difTarjetas, true) : '<span class="dif-na">sin cerrar</span>'}</td>
                </tr></tfoot>` : ''}
            </table>
        </div>
        ${notas}`;
}

function pintarCierres() {
    $('#titulo-cierres').textContent = `Cierres de caja · ${fechaLarga(diaSeleccionado)}`;
    const desde = diaSeleccionado, hasta = diaSeleccionado + DIA;
    // Cajas cerradas de ese día + las que siguen abiertas desde ese día (sin repetir)
    const vistos = new Set();
    const delDia = [
        ...cierres,
        ...turnosAbiertos.filter(t => t.abiertoTs >= desde && t.abiertoTs < hasta)
    ].filter(t => !vistos.has(t.id) && vistos.add(t.id));

    if (!delDia.length) {
        $('#lista-cierres').innerHTML = '<p class="vacio">No hubo cajas abiertas este día.</p>';
        return;
    }

    const dia = sumarCajas(delDia);
    // Siempre primero la mañana y después la tarde
    const secciones = [
        { clave: 'mañana', titulo: 'Turno mañana' },
        { clave: 'tarde', titulo: 'Turno tarde' }
    ].map(({ clave, titulo }) => {
        const delTurno = delDia.filter(t => jornadaDe(t) === clave);
        if (!delTurno.length) return `<section class="bloque-turno"><h4>${titulo}</h4><p class="vacio vacio-turno">No se abrió caja en este turno.</p></section>`;
        return `<section class="bloque-turno"><h4>${titulo} <span>${pesos(sumarCajas(delTurno).total)}</span></h4>${tablaTurno(delTurno)}</section>`;
    }).join('');

    const cantidadCajas = new Set(delDia.map(c => c.caja || 1)).size;
    $('#lista-cierres').innerHTML = `
        <div class="total-dia">
            <div><span>Total del día</span><b>${pesos(dia.total)}</b><small>${dia.ventas} ventas · ${cantidadCajas === 1 ? '1 caja' : 'las dos cajas'}</small></div>
            <div><span>Efectivo</span><b>${pesos(dia.efectivo)}</b></div>
            <div><span>Débito</span><b>${pesos(dia.debito + dia.credito)}</b></div>
            <div><span>Cuadre efectivo</span>${dia.cerradas ? difHtml(dia.difEfectivo) : '<span class="dif-na">sin cierres</span>'}</div>
        </div>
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
                <td>${p.porPeso ? 'Sí' : ''}</td>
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
        const minimo = $('#stock-minimo').value === '' ? null : (Number($('#stock-minimo').value) || 0);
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
    soloNumeros($('#stock-cantidad'));
    soloNumeros($('#stock-minimo'));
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
