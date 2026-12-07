// Panel de la jefa: resumen del día, ventas, cierres de caja, retiros, stock y balanza
import { estado, esJefa } from './estado.js';
import { STOCK_MINIMO_POR_DEFECTO } from './config.js';
import { leerCodigoBalanza } from './balanza.js';
import {
    $, $$, esc, pesos, kg, hora, fechaHora, fechaLarga, inicioDia, fechaInput, desdeFechaInput,
    normalizar, parseStock, aviso, abrirModal, cerrarModal, METODOS, totalesVacios, cantidadTexto, textoCaja, efectivoEnCaja,
    coincideBusqueda, imagenHtml, parsePrecio
} from './util.js';
import { ESTADOS_RETIRO } from './retiros.js';

const DIA = 24 * 60 * 60 * 1000;
let diaSeleccionado = inicioDia();
let ventas = [];
let cierres = [];
let turnosAbiertos = [];
let retiros = [];
let subs = { ventas: null, cierres: null, turnos: null, retiros: null };
let iniciado = false;
let tabActiva = 'resumen';
let categoriaStock = '';
let categoriasCatalogo = [];      // todas las categorías del catálogo, aunque estén vacías          // categoría elegida en los chips de Stock ('' = todas)
const preciosEnEdicion = {};      // id -> precio escrito por la jefa y aún sin guardar

const minimoDe = (p) => (p.stockMinimo != null ? p.stockMinimo : STOCK_MINIMO_POR_DEFECTO);
const ventasValidas = () => ventas.filter(v => !v.anulada);

// ---------- Filtro por día ----------
function pintarDia() {
    const hoy = inicioDia();
    const largo = fechaLarga(diaSeleccionado);
    $('#panel-fecha').value = fechaInput(diaSeleccionado);
    $('#panel-fecha').max = fechaInput(hoy);
    $('#dia-texto').textContent = largo + (diaSeleccionado === hoy ? ' (hoy)' : diaSeleccionado === hoy - DIA ? ' (ayer)' : '');
    $('#dia-hoy').disabled = diaSeleccionado === hoy;
    $('#dia-siguiente').disabled = diaSeleccionado >= hoy;
    $('#titulo-ventas').textContent = `Ventas · ${largo}`;
    $('#titulo-retiros').textContent = `Retiros de caja · ${largo}`;
}

function cambiarDia(ts) {
    const dia = inicioDia(Math.min(ts, Date.now()));
    if (dia === diaSeleccionado) { pintarDia(); return; }
    diaSeleccionado = dia;
    pintarDia();
    suscribirDia();
    pintarCierres();
}

// ---------- Suscripciones ----------
function suscribirDia() {
    if (subs.ventas) subs.ventas();
    if (subs.cierres) subs.cierres();
    if (subs.retiros) subs.retiros();
    const desde = diaSeleccionado, hasta = diaSeleccionado + DIA;
    subs.retiros = estado.api.escucharRetiros(desde, hasta, (lista) => { retiros = lista; pintarRetiros(); pintarResumen(); });
    subs.ventas = estado.api.escucharVentas(desde, hasta, (lista) => { ventas = lista; pintarTodo(); });
    subs.cierres = estado.api.escucharCierres(desde, hasta, (lista) => { cierres = lista; pintarCierres(); });
}

export function mostrarPanel() {
    if (!esJefa()) return;
    if (!iniciado) {
        iniciado = true;
        pintarDia();
        suscribirDia();
        subs.categorias = estado.api.escucharCategorias((lista) => { categoriasCatalogo = lista; pintarStock(); });
        subs.turnos = estado.api.escucharTurnosAbiertos((lista) => { turnosAbiertos = lista; pintarTurnos(); pintarCierres(); });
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
    const validosRet = retiros.filter(r => r.estado !== 'anulado');
    const pendRet = validosRet.filter(r => r.estado === 'pendiente').length;
    $('#res-retiros').textContent = pesos(validosRet.reduce((a, r) => a + r.monto, 0));
    $('#res-retiros-detalle').textContent = !validosRet.length ? 'sin retiros'
        : pendRet ? `${pendRet} esperando foto` : `${validosRet.length} con foto`;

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
                    ${t.retiros ? `<span>Retiros <b>${pesos(t.retiros)}</b></span>` : ''}
                    <span>Efectivo en caja <b>${pesos(efectivoEnCaja(t))}</b></span>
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
    const s = { ventas: 0, ...totalesVacios(), total: 0, retiros: 0, difEfectivo: 0, difTarjetas: 0, cerradas: 0 };
    lista.forEach(c => {
        s.ventas += c.ventas;
        s.retiros += c.retiros || 0;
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
            ventas: 0, totales: totalesVacios(), retiros: 0, difEfectivo: 0, difTarjetas: 0, cerradas: 0, conMaquina: false, notas: []
        });
        g.aperturas++;
        if (!g.cajeras.includes(t.cajeraNombre)) g.cajeras.push(t.cajeraNombre);
        g.desde = Math.min(g.desde, t.abiertoTs);
        g.ventas += t.ventas;
        g.retiros += t.retiros || 0;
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
        cuadre += `${g.cerradas ? '<br>' : ''}<span class="en-curso">En curso</span><small>Debe haber ${pesos(efectivoEnCaja(g.abierta))}</small>`;
    }
    return `<tr class="${g.abierta ? 'fila-abierta' : ''}">
        <td><b>Caja ${g.caja}</b><small>${esc(g.cajeras.join(', '))} · ${horario}${veces}</small></td>
        <td class="num">${g.ventas}</td>
        <td class="num"><b>${pesos(g.totales.efectivo)}</b></td>
        <td class="num">${tarjetasHtml(g.totales.debito, g.totales.credito)}</td>
        <td class="num">${g.retiros ? pesos(g.retiros) : '—'}</td>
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
                <thead><tr><th>Caja</th><th class="num">Ventas</th><th class="num">Efectivo</th><th class="num">Débito</th><th class="num">Retiros</th><th class="num">Total</th><th>Cuadre</th></tr></thead>
                <tbody>${grupos.map(filaCaja).join('')}</tbody>
                ${grupos.length > 1 ? `<tfoot><tr>
                    <td><b>Total de las dos cajas</b></td>
                    <td class="num">${s.ventas}</td>
                    <td class="num"><b>${pesos(s.efectivo)}</b></td>
                    <td class="num">${tarjetasHtml(s.debito, s.credito)}</td>
                    <td class="num">${s.retiros ? pesos(s.retiros) : '—'}</td>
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
            <div><span>Retiros</span><b>${pesos(dia.retiros)}</b></div>
            <div><span>Cuadre efectivo</span>${dia.cerradas ? difHtml(dia.difEfectivo) : '<span class="dif-na">sin cierres</span>'}</div>
        </div>
        ${secciones}`;
}

// ---------- Stock: igual que el catálogo, ordenado por categoría, con fotos y buscador ----------
function filtrarStock() {
    const q = $('#stock-buscar').value;
    const filtro = $('#stock-filtro').value;
    let lista = estado.productos;
    if (q.trim()) lista = lista.filter(p => coincideBusqueda(`${p.nombre} ${p.categoria} ${p.codigos.join(' ')}`, q));
    if (filtro === 'bajo') lista = lista.filter(p => p.stock !== null && p.stock <= minimoDe(p));
    if (filtro === 'agotado') lista = lista.filter(p => p.stock !== null && p.stock <= 0);
    if (filtro === 'sin-control') lista = lista.filter(p => p.stock === null);
    if (filtro === 'peso') lista = lista.filter(p => p.porPeso);
    if (filtro === 'sin-precio') lista = lista.filter(p => p.precio == null);
    return lista;
}

function filaStock(p) {
    const clase = p.stock === null ? 'sin' : p.stock <= 0 ? 'rojo' : p.stock <= minimoDe(p) ? 'naranjo' : 'verde';
    const stockTxt = p.stock === null ? 'Sin stock anotado' : p.stock <= 0 ? 'Agotado' : (p.porPeso ? kg(p.stock) : p.stock);
    const enEdicion = preciosEnEdicion[p.id];
    const valor = enEdicion != null ? enEdicion : p.precio;
    const precio = esJefa()
        ? `<span class="precio-editable">
                <input type="text" inputmode="numeric" data-precio="${esc(p.id)}" value="${valor == null ? '' : '$' + valor.toLocaleString('es-CL')}" placeholder="Sin precio" aria-label="Precio de ${esc(p.nombre)}" maxlength="12">
                <button type="button" class="btn btn-primario btn-chico" data-guardar-precio="${esc(p.id)}" ${enEdicion != null ? '' : 'hidden'}>Guardar</button>
           </span>${p.porPeso ? '<small>por kilo</small>' : ''}`
        : `${p.precio == null ? '—' : pesos(p.precio)}${p.porPeso ? '<small>/kg</small>' : ''}`;
    return `<div class="stock-fila">
        ${imagenHtml(p.imagen, p.nombre, 'stock-foto', 48)}
        <div class="stock-nombre"><b>${esc(p.nombre)}</b>${p.codigos.length ? `<small>${esc(p.codigos.join(' · '))}</small>` : '<small>Sin código</small>'}</div>
        <div class="stock-precio">${precio}</div>
        <div class="stock-cant"><span class="stock-pill ${clase}">${stockTxt}</span>${p.porPeso ? '<small>por kilo</small>' : ''}</div>
    </div>`;
}

function pintarStock() {
    // No se repinta mientras la jefa escribe un precio (se perdería lo que escribe)
    const activo = document.activeElement;
    const editandoId = activo && activo.dataset && activo.dataset.precio;

    const lista = filtrarStock();
    const porCategoria = {};
    lista.forEach(p => { (porCategoria[p.categoria] = porCategoria[p.categoria] || []).push(p); });
    const todas = [...new Set([...categoriasCatalogo, ...estado.productos.map(p => p.categoria)])].sort((a, b) => a.localeCompare(b, 'es'));
    // Sin búsqueda ni filtro se muestran también las categorías vacías (por ejemplo FRUTERIA)
    const mostrarVacias = !$('#stock-buscar').value.trim() && !$('#stock-filtro').value;
    if (categoriaStock && !todas.includes(categoriaStock)) categoriaStock = '';

    $('#stock-chips').innerHTML = ['', ...todas].map(c => {
        const n = c ? (porCategoria[c] || []).length : lista.length;
        return `<button type="button" class="chip ${c === categoriaStock ? 'activo' : ''}" data-cat="${esc(c)}">${c ? esc(c) : 'Todas'} <small>${n}</small></button>`;
    }).join('');

    const categorias = (mostrarVacias ? todas : Object.keys(porCategoria).sort((a, b) => a.localeCompare(b, 'es')))
        .filter(c => !categoriaStock || c === categoriaStock);
    $('#stock-total').textContent = `${lista.length} ${lista.length === 1 ? 'producto' : 'productos'}`;
    $('#lista-stock').innerHTML = categorias.length
        ? categorias.map(cat => {
            const prods = (porCategoria[cat] || []).sort((x, y) => x.nombre.localeCompare(y.nombre, 'es', { sensitivity: 'base' }));
            return `<section class="stock-categoria">
                <h4>${esc(cat)} <span>${prods.length}</span></h4>
                ${prods.length ? prods.map(filaStock).join('') : '<p class="vacio stock-vacia">Todavía no hay productos en esta categoría. Se agregan en el admin del catálogo (Agregar / Editar Producto).</p>'}
            </section>`;
        }).join('')
        : '<p class="vacio">No hay productos para mostrar.</p>';

    if (editandoId) {
        const inp = $(`[data-precio="${CSS.escape(editandoId)}"]`);
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    }
}

async function guardarPrecio(id) {
    if (!esJefa()) return;
    const p = estado.porId[id];
    const nuevo = preciosEnEdicion[id];
    if (!p || nuevo == null) return;
    if (!(nuevo > 0)) { aviso('El precio debe ser mayor a $0', 'error'); return; }
    if (!confirm(`¿Cambiar el precio de "${p.nombre}"?\n\n${p.precio == null ? 'Sin precio' : pesos(p.precio)}  →  ${pesos(nuevo)}${p.porPeso ? ' por kilo' : ''}\n\nSe cambia también en el catálogo de precios.`)) return;
    try {
        await estado.api.cambiarPrecio(p, nuevo, estado.usuario);
        delete preciosEnEdicion[id];
        if (document.activeElement) document.activeElement.blur();
        aviso(`Precio de ${p.nombre}: ${pesos(nuevo)}`);
        pintarStock();
    } catch (err) {
        console.error(err);
        aviso('No se pudo cambiar el precio: ' + (err.code === 'permission-denied' ? 'faltan las reglas nuevas de Firebase.' : (err.code || err.message)), 'error');
    }
}

// ---------- Retiros ----------
function pintarRetiros() {
    const filtro = $('#filtro-retiros').value;
    const lista = retiros.filter(r => !filtro || r.estado === filtro);
    const validos = retiros.filter(r => r.estado !== 'anulado');
    const pendientes = validos.filter(r => r.estado === 'pendiente');
    $('#retiros-resumen').innerHTML = `
        <div><span>Total retirado</span><b>${pesos(validos.reduce((a, r) => a + r.monto, 0))}</b><small>${validos.length} ${validos.length === 1 ? 'retiro' : 'retiros'}</small></div>
        <div><span>Confirmados con foto</span><b>${validos.length - pendientes.length}</b></div>
        <div><span>Esperando foto</span><b class="${pendientes.length ? 'naranjo' : ''}">${pendientes.length}</b></div>`;
    $('#tabla-retiros').innerHTML = lista.length
        ? lista.map(r => {
            const e = ESTADOS_RETIRO[r.estado] || ESTADOS_RETIRO.pendiente;
            const accion = r.estado === 'confirmado'
                ? `<button type="button" class="btn btn-borde btn-chico" data-foto="${esc(r.id)}">Ver foto</button>`
                : r.estado === 'anulado' ? `<small>por ${esc(r.anuladoPor || '')}</small>` : '';
            return `<tr class="${r.estado === 'anulado' ? 'anulada' : ''}">
                <td>${hora(r.ts)}</td>
                <td><span class="caja-tag">Caja ${r.caja || 1}</span>${r.jornada ? `<small>Turno ${esc(r.jornada)}</small>` : ''}</td>
                <td><b>${esc(r.proveedor)}</b></td>
                <td class="num"><b>${pesos(r.monto)}</b></td>
                <td><span class="retiro-estado ${e.clase}">${e.nombre}</span>${r.fotoTs ? `<small>foto ${hora(r.fotoTs)}</small>` : ''}</td>
                <td>${accion}</td>
            </tr>`;
        }).join('')
        : '<tr><td colspan="6" class="vacio">No hay retiros este día.</td></tr>';
}

async function verFotoRetiro(id) {
    const r = retiros.find(x => x.id === id);
    if (!r) return;
    $('#venta-detalle').innerHTML = `
        <h2>Retiro de ${pesos(r.monto)}</h2>
        <p class="ayuda">${esc(r.proveedor)} · Caja ${r.caja || 1} · ${fechaLarga(r.ts)} a las ${hora(r.ts)}${r.fotoTs ? ` · foto enviada a las ${hora(r.fotoTs)}` : ''}</p>
        <div class="foto-retiro"><p class="vacio">Cargando foto...</p></div>`;
    abrirModal('modal-venta');
    try {
        const foto = await estado.api.fotoRetiro(id);
        $('#venta-detalle .foto-retiro').innerHTML = foto
            ? `<a href="${esc(foto)}" target="_blank" rel="noopener"><img src="${esc(foto)}" alt="Foto de la boleta del retiro"></a>`
            : '<p class="vacio">No se encontró la foto.</p>';
    } catch (err) {
        console.error(err);
        $('#venta-detalle .foto-retiro').innerHTML = '<p class="vacio">No se pudo cargar la foto.</p>';
    }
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
        // Stock y Balanza no dependen del día
        $('#filtro-dia').hidden = ['stock', 'ajustes'].includes(tabActiva);
    }));

    $('#panel-fecha').addEventListener('change', (e) => {
        if (!e.target.value) return;
        cambiarDia(desdeFechaInput(e.target.value));
    });
    // Un día se suma con la fecha (no con 24 h) para no fallar en los cambios de horario
    const moverDia = (n) => { const d = new Date(diaSeleccionado); d.setDate(d.getDate() + n); cambiarDia(d.getTime()); };
    $('#dia-anterior').addEventListener('click', () => moverDia(-1));
    $('#dia-siguiente').addEventListener('click', () => moverDia(1));
    $('#dia-hoy').addEventListener('click', () => cambiarDia(Date.now()));

    $('#filtro-metodo').addEventListener('change', pintarVentas);
    $('#tabla-ventas').addEventListener('click', (e) => {
        const b = e.target.closest('[data-ver]');
        if (b) verVenta(b.dataset.ver);
    });

    $('#stock-buscar').addEventListener('input', pintarStock);
    $('#stock-filtro').addEventListener('change', pintarStock);
    $('#stock-chips').addEventListener('click', (e) => {
        const c = e.target.closest('[data-cat]');
        if (!c) return;
        categoriaStock = c.dataset.cat;
        pintarStock();
    });
    // Precios: solo la jefa los cambia
    $('#lista-stock').addEventListener('input', (e) => {
        const inp = e.target.closest('[data-precio]');
        if (!inp) return;
        const n = parsePrecio(inp.value);
        inp.value = n != null ? '$' + n.toLocaleString('es-CL') : '';
        const p = estado.porId[inp.dataset.precio];
        const cambiado = p && n != null && n !== p.precio;
        if (cambiado) preciosEnEdicion[p.id] = n; else delete preciosEnEdicion[inp.dataset.precio];
        const btn = inp.parentElement.querySelector('[data-guardar-precio]');
        if (btn) btn.hidden = !cambiado;
    });
    $('#lista-stock').addEventListener('keydown', (e) => {
        const inp = e.target.closest('[data-precio]');
        if (!inp) return;
        if (e.key === 'Enter') { e.preventDefault(); guardarPrecio(inp.dataset.precio); }
        if (e.key === 'Escape') { delete preciosEnEdicion[inp.dataset.precio]; pintarStock(); }
    });
    $('#lista-stock').addEventListener('click', (e) => {
        const b = e.target.closest('[data-guardar-precio]');
        if (b) guardarPrecio(b.dataset.guardarPrecio);
    });

    $('#tabla-retiros').addEventListener('click', (e) => {
        const b = e.target.closest('[data-foto]');
        if (b) verFotoRetiro(b.dataset.foto);
    });
    $('#filtro-retiros').addEventListener('change', pintarRetiros);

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
