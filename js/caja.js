/*
 * Pantalla de caja: buscar/escanear productos, armar la venta y cobrar.
 * Atajos: Enter agrega · F2 cobra · flechas eligen · "3*" antes del código vende 3 unidades.
 */
import { estado } from './estado.js';
import { balanza, leerCodigoBalanza } from './balanza.js';
import { $, $$, esc, pesos, kg, normalizar, parsePrecio, aviso, abrirModal, cerrarModal, sonido, cantidadTexto, METODOS, imagenHtml } from './util.js';

let carrito = [];
let seleccion = 0;
let resultadosActuales = [];
let categoriaActiva = '';
let productoPesando = null;
let metodoPago = 'efectivo';
let cobrando = false;

const MAX_RESULTADOS = 120;

// ---------- Carrito (se guarda por si se recarga la página) ----------
const claveCarrito = () => 'pos_carrito_' + (estado.usuario ? estado.usuario.uid : '');
function guardarCarrito() { try { localStorage.setItem(claveCarrito(), JSON.stringify(carrito)); } catch (e) {} }
function recuperarCarrito() {
    try { carrito = JSON.parse(localStorage.getItem(claveCarrito())) || []; } catch (e) { carrito = []; }
}

const totalCarrito = () => carrito.reduce((s, it) => s + it.subtotal, 0);
const redondear = (n) => Math.round(n);

export function enfocarBuscador() {
    if (document.body.dataset.pantalla !== 'caja') return;
    if (document.querySelector('.modal.abierto')) return;
    const b = $('#buscar');
    if (b) b.focus();
}

// ---------- Stock disponible ----------
// Cuánto de ese producto ya está en la venta actual
const enCarrito = (id) => carrito.filter(it => it.id === id).reduce((s, it) => s + Number(it.cantidad), 0);

// No deja vender más de lo que hay. Un producto sin stock anotado cuenta como sin stock.
function hayStock(prod, cantidad) {
    const actual = estado.porId[prod.id] || prod;   // siempre el stock más reciente
    const stock = actual.stock === null ? 0 : actual.stock;
    const disponible = Math.round((stock - enCarrito(prod.id)) * 1000) / 1000;
    if (cantidad <= disponible + 0.0005) return true;
    sonido(false);
    const stockTexto = prod.porPeso ? kg(stock) : stock;
    aviso(disponible > 0
        ? `Solo quedan ${prod.porPeso ? kg(disponible) : disponible} de "${prod.nombre}".`
        : enCarrito(prod.id) > 0
            ? `Ya están en la venta todas las unidades de "${prod.nombre}" que hay en stock (${stockTexto}).`
            : actual.stock === null
                ? `"${prod.nombre}" no tiene stock anotado. Anótalo en el admin del catálogo (Editar producto o Agregar Stock).`
                : `"${prod.nombre}" no tiene stock. Agrégalo en el admin del catálogo (Agregar Stock).`, 'error');
    return false;
}

// ---------- Agregar productos ----------
function agregar(prod, cantidad = 1) {
    if (!prod) return;
    if (prod.precio == null) {
        sonido(false);
        aviso(`"${prod.nombre}" no tiene precio. Corrígelo en el admin del catálogo.`, 'error');
        return;
    }
    if (prod.porPeso) {
        if (hayStock(prod, 0.001)) pedirPeso(prod);
        return;
    }
    if (!hayStock(prod, cantidad)) return;
    const existente = carrito.find(it => it.id === prod.id && !it.porPeso && it.precio === prod.precio);
    if (existente) {
        existente.cantidad += cantidad;
        existente.subtotal = existente.precio * existente.cantidad;
        destacar(existente.key);
    } else {
        const item = { key: Date.now() + Math.random(), id: prod.id, nombre: prod.nombre, precio: prod.precio, porPeso: false, cantidad, subtotal: prod.precio * cantidad };
        carrito.push(item);
        destacar(item.key);
    }
    sonido(true);
    pintarCarrito();
}

function agregarConPeso(prod, pesoKg, subtotalFijo) {
    if (!(pesoKg > 0)) { aviso('El peso debe ser mayor a 0', 'error'); return; }
    if (!hayStock(prod, pesoKg)) return;
    const item = {
        key: Date.now() + Math.random(), id: prod.id, nombre: prod.nombre, precio: prod.precio,
        porPeso: true, cantidad: Math.round(pesoKg * 1000) / 1000,
        subtotal: subtotalFijo != null ? subtotalFijo : redondear(prod.precio * pesoKg)
    };
    carrito.push(item);
    destacar(item.key);
    sonido(true);
    pintarCarrito();
}

let ultimoDestacado = null;
function destacar(key) { ultimoDestacado = key; }

// ---------- Pesar ----------
function pedirPeso(prod) {
    productoPesando = prod;
    $('#peso-titulo').textContent = prod.nombre;
    $('#peso-producto').textContent = `${pesos(prod.precio)} por kilo`;
    $('#peso-gramos').value = '';
    pintarPesoVivo();
    calcularPeso();
    abrirModal('modal-peso');
    // Si la balanza ya marca un peso estable, se propone directamente
    if (balanza.conectada && balanza.pesoKg > 0) {
        $('#peso-gramos').value = Math.round(balanza.pesoKg * 1000);
        calcularPeso();
        setTimeout(() => $('#peso-gramos').select(), 80);
    }
}

function pintarPesoVivo() {
    const caja = $('#peso-vivo');
    caja.hidden = !balanza.conectada;
    if (balanza.conectada) {
        $('#peso-vivo-valor').textContent = balanza.pesoKg != null ? kg(balanza.pesoKg) : 'esperando...';
        caja.classList.toggle('estable', balanza.estable);
    }
}

function calcularPeso() {
    if (!productoPesando) return;
    const g = Number(($('#peso-gramos').value || '').replace(/[^0-9]/g, '')) || 0;
    $('#peso-calculo').textContent = g ? `${kg(g / 1000)} = ${pesos(productoPesando.precio * g / 1000)}` : 'Escribe los gramos que marca la balanza';
}

// ---------- Buscar ----------
function buscarProductos(texto) {
    const q = normalizar(texto);
    let lista = estado.productos;
    if (categoriaActiva && !q) lista = lista.filter(p => p.categoria === categoriaActiva);
    if (q) {
        const palabras = q.split(/\s+/);
        lista = lista.filter(p => {
            const t = normalizar(`${p.nombre} ${p.categoria} ${p.codigos.join(' ')} ${p.plu}`);
            return palabras.every(w => t.includes(w));
        });
        // primero los que empiezan con lo buscado
        lista = [...lista].sort((a, b) => (normalizar(b.nombre).startsWith(q) ? 1 : 0) - (normalizar(a.nombre).startsWith(q) ? 1 : 0));
    }
    return lista;
}

function pintarResultados() {
    const texto = $('#buscar').value;
    const todos = buscarProductos(texto.replace(/^\s*\d+\s*[*xX]\s*/, ''));
    resultadosActuales = todos.slice(0, MAX_RESULTADOS);
    if (seleccion >= resultadosActuales.length) seleccion = 0;
    const cont = $('#resultados');
    if (!estado.productos.length) {
        cont.innerHTML = '<p class="vacio">Cargando productos...</p>';
        return;
    }
    if (!resultadosActuales.length) {
        cont.innerHTML = `<p class="vacio">No hay productos que coincidan con "${esc(texto)}".</p>`;
        return;
    }
    cont.innerHTML = resultadosActuales.map((p, i) => {
        const agotado = p.stock === null || p.stock <= 0;
        const stockTxt = agotado
            ? `<span class="res-stock agotado">${p.stock === null ? 'Sin stock anotado' : 'Sin stock'}</span>`
            : `<span class="res-stock ${p.stock <= (p.stockMinimo ?? 5) ? 'bajo' : ''}">Stock ${p.porPeso ? kg(p.stock) : p.stock}</span>`;
        return `
        <button type="button" class="res-item ${i === seleccion && texto.trim() ? 'seleccionado' : ''} ${p.precio == null ? 'sin-precio' : ''} ${agotado ? 'sin-stock' : ''}" data-i="${i}" role="option">
            ${imagenHtml(p.imagen, p.nombre, 'res-img', 56)}
            <span class="res-nombre">${esc(p.nombre)}</span>
            <span class="res-precio">${p.precio == null ? 'Sin precio' : pesos(p.precio)}${p.porPeso ? '<small>/kg</small>' : ''}</span>
            <span class="res-meta">${p.porPeso ? '<span class="res-peso">Por kilo</span>' : ''}${stockTxt}</span>
        </button>`;
    }).join('') + (todos.length > MAX_RESULTADOS ? `<p class="vacio">Y ${todos.length - MAX_RESULTADOS} más... escribe para filtrar.</p>` : '');
    const sel = cont.querySelector('.seleccionado');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
}

function pintarChips() {
    const cats = [...new Set(estado.productos.map(p => p.categoria))].sort((a, b) => a.localeCompare(b, 'es'));
    $('#chips').innerHTML = ['', ...cats].map(c =>
        `<button type="button" class="chip ${c === categoriaActiva ? 'activo' : ''}" data-cat="${esc(c)}">${c ? esc(c) : 'Todos'}</button>`).join('');
}

// Enter en el buscador: código de barras, etiqueta de balanza o producto elegido
function procesarEntrada() {
    const input = $('#buscar');
    let texto = input.value.trim();
    if (!texto) return;

    // "3*codigo" o "3x" = cantidad
    let cantidad = 1;
    const m = texto.match(/^(\d{1,3})\s*[*xX]\s*(.*)$/);
    if (m) { cantidad = Number(m[1]) || 1; texto = m[2].trim(); }

    const limpiar = () => { input.value = ''; seleccion = 0; pintarResultados(); };

    if (texto) {
        // 1) Código de barras exacto
        const porCodigo = estado.porCodigo[texto.toLowerCase()];
        if (porCodigo) { agregar(porCodigo, cantidad); limpiar(); return; }

        // 2) Etiqueta de balanza
        const bal = leerCodigoBalanza(texto, estado.config);
        if (bal) {
            const prod = estado.porPlu[String(Number(bal.plu))];
            if (!prod) {
                sonido(false);
                aviso(`La etiqueta de balanza trae el código ${bal.plu}, que no está asignado a ningún producto (anótalo como PLU en el admin del catálogo).`, 'error');
                limpiar();
                return;
            }
            if (bal.pesoKg != null) agregarConPeso(prod, bal.pesoKg);
            else if (prod.precio) agregarConPeso(prod, bal.precio / prod.precio, bal.precio);
            limpiar();
            return;
        }

        // 3) Parece un código de barras pero no existe: se ofrece asignarlo a un producto
        if (/^\d{7,}$/.test(texto)) {
            sonido(false);
            limpiar();
            pedirAsignarCodigo(texto, cantidad);
            return;
        }
    }

    // 4) Producto elegido en la lista
    const prod = resultadosActuales[seleccion];
    if (prod) { agregar(prod, cantidad); limpiar(); }
}

// ---------- Código no registrado ----------
let codigoPendiente = null;
let cantidadPendiente = 1;
let opcionesCodigo = [];
let eleccionCodigo = -1;

function pedirAsignarCodigo(codigo, cantidad) {
    codigoPendiente = codigo;
    cantidadPendiente = cantidad;
    eleccionCodigo = -1;
    $('#codigo-leido').textContent = codigo;
    $('#codigo-buscar').value = '';
    pintarOpcionesCodigo();
    abrirModal('modal-codigo');
}

function pintarOpcionesCodigo() {
    const q = $('#codigo-buscar').value;
    opcionesCodigo = q.trim() ? buscarProductos(q).slice(0, 30) : [];
    if (eleccionCodigo >= opcionesCodigo.length) eleccionCodigo = -1;
    $('#codigo-resultados').innerHTML = !q.trim()
        ? '<p class="vacio">Escribe parte del nombre para buscar el producto.</p>'
        : opcionesCodigo.length
            ? opcionesCodigo.map((p, i) => `
                <button type="button" class="codigo-opcion ${i === eleccionCodigo ? 'elegida' : ''}" data-i="${i}">
                    ${imagenHtml(p.imagen, p.nombre, 'opcion-img', 44)}
                    <span>${esc(p.nombre)}<small>${esc(p.categoria)}${p.codigos.length ? ` · ${p.codigos.length} código(s)` : ' · sin código'}</small></span>
                    <b>${p.precio == null ? 'Sin precio' : pesos(p.precio)}</b>
                </button>`).join('')
            : '<p class="vacio">No hay productos con ese nombre.</p>';
    const elegido = opcionesCodigo[eleccionCodigo];
    $('#codigo-elegido').innerHTML = elegido ? `Producto elegido: <b>${esc(elegido.nombre)}</b>` : '';
    $('#btn-codigo-guardar').disabled = !elegido;
    $('#btn-codigo-solo-vender').disabled = !elegido;
    const sel = $('#codigo-resultados .elegida');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
}

async function resolverCodigo(guardar) {
    const prod = opcionesCodigo[eleccionCodigo];
    if (!prod || !codigoPendiente) return;
    const codigo = codigoPendiente;
    cerrarModal('modal-codigo');
    if (guardar) {
        try {
            await estado.api.actualizarProducto(prod.id, { codigos: [...prod.codigos, codigo] });
            aviso(`Código ${codigo} guardado en "${prod.nombre}"`);
        } catch (err) {
            console.error(err);
            aviso('No se pudo guardar el código: ' + (err.code === 'permission-denied' ? 'sin permiso en Firebase' : (err.message || err)), 'error');
        }
    }
    agregar(prod, cantidadPendiente);
    codigoPendiente = null;
    enfocarBuscador();
}

// ---------- Ticket ----------
function pintarCarrito() {
    const lista = $('#ticket-lista');
    lista.innerHTML = carrito.map(it => `
        <li class="ticket-item ${it.key === ultimoDestacado ? 'nuevo' : ''}" data-key="${it.key}">
            ${imagenHtml((estado.porId[it.id] || {}).imagen, it.nombre, 'ti-img', 40)}
            <div class="ti-info">
                <span class="ti-nombre">${esc(it.nombre)}</span>
                <span class="ti-detalle">${it.porPeso ? `${kg(it.cantidad)} × ${pesos(it.precio)}/kg` : `${pesos(it.precio)} c/u`}</span>
            </div>
            ${it.porPeso
                ? `<span class="ti-cant-peso">${kg(it.cantidad)}</span>`
                : `<div class="ti-cant">
                        <button type="button" data-acc="menos" aria-label="Quitar uno">−</button>
                        <span>${it.cantidad}</span>
                        <button type="button" data-acc="mas" aria-label="Agregar uno">+</button>
                   </div>`}
            <strong class="ti-sub">${pesos(it.subtotal)}</strong>
            <button type="button" class="ti-quitar" data-acc="quitar" aria-label="Quitar producto">&times;</button>
        </li>`).join('');
    $('#ticket-vacio').hidden = carrito.length > 0;
    $('#ticket-total').textContent = pesos(totalCarrito());
    $('#btn-cobrar').disabled = carrito.length === 0;
    const nuevo = lista.querySelector('.nuevo');
    if (nuevo) nuevo.scrollIntoView({ block: 'nearest' });
    guardarCarrito();
}

// Revisa que todo lo que está en la venta tenga stock (por si cambió o venía de antes)
function productoSinStockEnVenta() {
    const ids = [...new Set(carrito.map(it => it.id))];
    return ids.map(id => estado.porId[id]).find(p => {
        if (!p) return false;
        const stock = p.stock === null ? 0 : p.stock;
        return enCarrito(p.id) > stock + 0.0005;
    });
}

// ---------- Cobrar ----------
function abrirCobro() {
    if (!carrito.length || cobrando) return;
    if (!estado.turno) { aviso('Primero abre la caja', 'error'); abrirModal('modal-abrir'); return; }
    const faltante = productoSinStockEnVenta();
    if (faltante) {
        sonido(false);
        const stock = faltante.stock === null ? 0 : faltante.stock;
        aviso(stock <= 0
            ? `No se puede cobrar: "${faltante.nombre}" no tiene stock. Quítalo de la venta.`
            : `No se puede cobrar: de "${faltante.nombre}" solo hay ${faltante.porPeso ? kg(stock) : stock}. Ajusta la cantidad.`, 'error');
        return;
    }
    const total = totalCarrito();
    $('#cobrar-total').textContent = pesos(total);
    $('#cobrar-recibido').value = '';
    elegirMetodo('efectivo');
    pintarBilletes(total);
    calcularVuelto();
    abrirModal('modal-cobrar');
    setTimeout(() => $('#cobrar-recibido').focus(), 80);
}

function elegirMetodo(m) {
    metodoPago = m;
    $$('#modal-cobrar .metodo').forEach(b => b.classList.toggle('activo', b.dataset.metodo === m));
    $('#cobrar-efectivo').hidden = m !== 'efectivo';
    $('#cobrar-tarjeta').hidden = m === 'efectivo';
    calcularVuelto();
    if (m === 'efectivo') $('#cobrar-recibido').focus();
    else $('#btn-confirmar-venta').focus();
}

function pintarBilletes(total) {
    const opciones = [total];
    [1000, 2000, 5000, 10000, 20000].forEach(b => {
        const redondeo = Math.ceil(total / b) * b;
        if (redondeo > total && !opciones.includes(redondeo)) opciones.push(redondeo);
    });
    opciones.sort((a, b) => a - b);
    $('#cobrar-billetes').innerHTML = opciones.slice(0, 6).map((v, i) =>
        `<button type="button" data-monto="${v}">${i === 0 ? 'Exacto ' : ''}${pesos(v)}</button>`).join('');
}

function calcularVuelto() {
    const total = totalCarrito();
    const caja = $('#cobrar-vuelto');
    const btn = $('#btn-confirmar-venta');
    if (metodoPago !== 'efectivo') { btn.disabled = false; return; }
    const recibido = parsePrecio($('#cobrar-recibido').value);
    if (!recibido) {
        caja.className = 'vuelto';
        caja.textContent = 'Sin monto = pago exacto';
        btn.disabled = false;
        return;
    }
    if (recibido < total) {
        caja.className = 'vuelto falta';
        caja.innerHTML = `Faltan <strong>${pesos(total - recibido)}</strong>`;
        btn.disabled = true;
    } else {
        caja.className = 'vuelto ok';
        caja.innerHTML = `Vuelto <strong>${pesos(recibido - total)}</strong>`;
        btn.disabled = false;
    }
}

async function confirmarVenta() {
    if (cobrando || !carrito.length) return;
    const total = totalCarrito();
    const recibido = metodoPago === 'efectivo' ? (parsePrecio($('#cobrar-recibido').value) || total) : null;
    if (metodoPago === 'efectivo' && recibido < total) return;
    const vuelto = metodoPago === 'efectivo' ? recibido - total : null;

    cobrando = true;
    $('#btn-confirmar-venta').disabled = true;
    try {
        const resultado = await estado.api.registrarVenta(
            { items: carrito, total, metodo: metodoPago, recibido, vuelto, turno: estado.turno, usuario: estado.usuario },
            estado.porId
        );
        cerrarModal('modal-cobrar');
        $('#listo-detalle').textContent = `${METODOS[metodoPago].nombre} · ${pesos(total)}` +
            (resultado === 'pendiente' ? ' · sin internet: se enviará al volver la conexión' : '');
        $('#listo-vuelto').innerHTML = metodoPago === 'efectivo'
            ? `Vuelto<strong>${pesos(vuelto)}</strong>`
            : '';
        carrito = [];
        pintarCarrito();
        abrirModal('modal-listo');
        setTimeout(() => $('#btn-listo').focus(), 80);
    } catch (err) {
        console.error(err);
        sonido(false);
        aviso('No se pudo registrar la venta: ' + (err.code === 'permission-denied' ? 'sin permiso en Firebase' : (err.message || err)), 'error');
    } finally {
        cobrando = false;
        $('#btn-confirmar-venta').disabled = false;
    }
}

// ---------- Inicio ----------
export function iniciarCaja() {
    const buscar = $('#buscar');

    estado.alCambiarProductos.push(() => {
        // Si el carrito quedó guardado de antes, se recupera al primer cargado de productos
        if (!carrito.length) { recuperarCarrito(); pintarCarrito(); }
        pintarChips();
        pintarResultados();
    });

    buscar.addEventListener('input', () => { seleccion = 0; pintarResultados(); });
    buscar.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); procesarEntrada(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); seleccion = Math.min(seleccion + 1, resultadosActuales.length - 1); pintarResultados(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); seleccion = Math.max(seleccion - 1, 0); pintarResultados(); }
        else if (e.key === 'Escape') { buscar.value = ''; pintarResultados(); }
    });

    $('#resultados').addEventListener('click', (e) => {
        const b = e.target.closest('.res-item');
        if (!b) return;
        agregar(resultadosActuales[Number(b.dataset.i)]);
        enfocarBuscador();
    });

    $('#chips').addEventListener('click', (e) => {
        const c = e.target.closest('.chip');
        if (!c) return;
        categoriaActiva = c.dataset.cat;
        buscar.value = '';
        pintarChips();
        pintarResultados();
        enfocarBuscador();
    });

    $('#ticket-lista').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-acc]');
        if (!btn) return;
        const key = Number(btn.closest('.ticket-item').dataset.key);
        const it = carrito.find(x => x.key === key);
        if (!it) return;
        if (btn.dataset.acc === 'mas') {
            if (!hayStock(it, 1)) return;
            it.cantidad++;
        }
        else if (btn.dataset.acc === 'menos') it.cantidad--;
        if (btn.dataset.acc === 'quitar' || it.cantidad <= 0) carrito = carrito.filter(x => x.key !== key);
        else it.subtotal = it.precio * it.cantidad;
        ultimoDestacado = null;
        pintarCarrito();
        enfocarBuscador();
    });

    $('#btn-vaciar').addEventListener('click', () => {
        if (carrito.length && confirm('¿Vaciar la venta actual?')) { carrito = []; pintarCarrito(); }
        enfocarBuscador();
    });

    $('#btn-cobrar').addEventListener('click', abrirCobro);

    // Peso
    $('#peso-gramos').addEventListener('input', (e) => {
        e.target.value = e.target.value.replace(/[^0-9]/g, '');
        calcularPeso();
    });
    $('#btn-usar-balanza').addEventListener('click', () => {
        if (balanza.pesoKg > 0) { $('#peso-gramos').value = Math.round(balanza.pesoKg * 1000); calcularPeso(); }
    });
    document.addEventListener('balanza', () => {
        if (!$('#modal-peso').classList.contains('abierto')) return;
        pintarPesoVivo();
    });
    $('#form-peso').addEventListener('submit', (e) => {
        e.preventDefault();
        const g = Number($('#peso-gramos').value) || 0;
        if (!g) { aviso('Escribe el peso en gramos', 'error'); return; }
        cerrarModal('modal-peso');
        agregarConPeso(productoPesando, g / 1000);
        productoPesando = null;
        enfocarBuscador();
    });

    // Código no registrado
    $('#codigo-buscar').addEventListener('input', () => { eleccionCodigo = 0; pintarOpcionesCodigo(); });
    $('#codigo-buscar').addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); eleccionCodigo = Math.min(eleccionCodigo + 1, opcionesCodigo.length - 1); pintarOpcionesCodigo(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); eleccionCodigo = Math.max(eleccionCodigo - 1, 0); pintarOpcionesCodigo(); }
    });
    $('#codigo-resultados').addEventListener('click', (e) => {
        const b = e.target.closest('.codigo-opcion');
        if (!b) return;
        eleccionCodigo = Number(b.dataset.i);
        pintarOpcionesCodigo();
        $('#btn-codigo-guardar').focus();
    });
    $('#form-codigo').addEventListener('submit', (e) => { e.preventDefault(); resolverCodigo(true); });
    $('#btn-codigo-solo-vender').addEventListener('click', () => resolverCodigo(false));

    // Cobro
    $$('#modal-cobrar .metodo').forEach(b => b.addEventListener('click', () => elegirMetodo(b.dataset.metodo)));
    $('#cobrar-recibido').addEventListener('input', (e) => {
        const n = parsePrecio(e.target.value);
        e.target.value = n ? n.toLocaleString('es-CL') : '';
        calcularVuelto();
    });
    $('#cobrar-billetes').addEventListener('click', (e) => {
        const b = e.target.closest('[data-monto]');
        if (!b) return;
        $('#cobrar-recibido').value = Number(b.dataset.monto).toLocaleString('es-CL');
        calcularVuelto();
        $('#btn-confirmar-venta').focus();
    });
    $('#form-cobrar').addEventListener('submit', (e) => { e.preventDefault(); confirmarVenta(); });

    $('#btn-listo').addEventListener('click', () => { cerrarModal('modal-listo'); enfocarBuscador(); });

    // Atajos de teclado
    document.addEventListener('keydown', (e) => {
        if (document.body.dataset.pantalla !== 'caja') return;
        const cobroAbierto = $('#modal-cobrar').classList.contains('abierto');
        if (e.key === 'F2') { e.preventDefault(); if (!cobroAbierto) abrirCobro(); return; }
        if (cobroAbierto && ['1', '2'].includes(e.key) && document.activeElement !== $('#cobrar-recibido')) {
            e.preventDefault();
            elegirMetodo(['efectivo', 'debito'][Number(e.key) - 1]);
            return;
        }
        if ($('#modal-listo').classList.contains('abierto') && e.key === 'Enter') {
            e.preventDefault(); cerrarModal('modal-listo'); enfocarBuscador(); return;
        }
        // Si el lector escanea con el foco en otro lado, el texto va igual al buscador
        const enCampo = e.target.closest('input, textarea, select');
        if (!enCampo && !document.querySelector('.modal.abierto') && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            buscar.focus();
        }
    });

    pintarCarrito();
}
