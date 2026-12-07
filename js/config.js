// Misma base de datos que el catálogo de precios: comparten productos y stock.
export const firebaseConfig = {
    apiKey: "AIzaSyAfle8tRTuz_33Su2H8fTwjUywRN5VKU7Q",
    authDomain: "panaderia-belen.firebaseapp.com",
    projectId: "panaderia-belen",
    storageBucket: "panaderia-belen.firebasestorage.app",
    messagingSenderId: "982156401466",
    appId: "1:982156401466:web:4b8167ae3b676f8b3ece03"
};

// Las ÚNICAS cuentas que entran. Se crean en Firebase → Authentication → Agregar usuario.
// Ninguna otra cuenta (por ejemplo las del admin del catálogo) puede entrar a la caja.
// Si cambias un correo aquí, cámbialo también en firestore.rules.
// App del celular del negocio (otro repositorio)
export const URL_APP_RETIROS = 'https://jordanloaiza87-coder.github.io/retiros-belen/';

export const CUENTAS = {
    'caja1@belen.cl':   { rol: 'caja', caja: 1, nombre: 'Caja 1' },
    'caja2@belen.cl':   { rol: 'caja', caja: 2, nombre: 'Caja 2' },
    'jessica@belen.cl': { rol: 'jefa', nombre: 'Jefa' },
    'celular@belen.cl': { rol: 'celular', nombre: 'Celular del negocio' }   // solo la app de retiros (repositorio retiros-belen)
};

export function perfilDeCuenta(cuenta) {
    if (!cuenta || !cuenta.email) return null;
    const c = CUENTAS[cuenta.email.trim().toLowerCase()];
    return c ? { uid: cuenta.uid, email: cuenta.email, ...c } : null;
}

// Con este stock o menos, el producto aparece como "stock bajo" en el panel de la jefa.
export const STOCK_MINIMO_POR_DEFECTO = 5;

// Formato de los códigos de barra que imprime una balanza etiquetadora (EAN-13 que empieza con 2):
//   2 X PPPPP VVVVV C   ->  PPPPP = código del producto (PLU), VVVVV = peso en gramos o precio
export const BALANZA_POR_DEFECTO = {
    modo: 'peso',      // 'peso' (gramos) o 'precio' (pesos)
    pluInicio: 2,      // posición donde empieza el PLU (0 = primer dígito)
    pluLargo: 5,
    valorInicio: 7,
    valorLargo: 5,
    baudios: 9600      // velocidad para balanzas conectadas por cable
};
