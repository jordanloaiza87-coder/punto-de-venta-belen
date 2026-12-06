// Estado compartido entre la caja y el panel
export const estado = {
    api: null,
    usuario: null,      // { uid, nombre, email, rol }
    turno: null,        // turno de caja abierto de esta cajera
    productos: [],
    porId: {},
    porCodigo: {},      // código de barras -> producto
    porPlu: {},         // código de balanza -> producto
    config: null,
    alCambiarProductos: []   // funciones a llamar cuando cambian los productos
};

export function cargarProductos(lista) {
    estado.productos = lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
    estado.porId = {};
    estado.porCodigo = {};
    estado.porPlu = {};
    lista.forEach(p => {
        estado.porId[p.id] = p;
        p.codigos.forEach(c => { estado.porCodigo[c.toLowerCase()] = p; });
        if (p.plu) estado.porPlu[String(Number(p.plu))] = p; // "00012" y "12" son el mismo PLU
    });
    estado.alCambiarProductos.forEach(fn => fn());
}

export const esJefa = () => estado.usuario && estado.usuario.rol === 'jefa';
