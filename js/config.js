// Misma base de datos que el catálogo de precios: comparten productos y stock.
export const firebaseConfig = {
    apiKey: "AIzaSyAfle8tRTuz_33Su2H8fTwjUywRN5VKU7Q",
    authDomain: "panaderia-belen.firebaseapp.com",
    projectId: "panaderia-belen",
    storageBucket: "panaderia-belen.firebasestorage.app",
    messagingSenderId: "982156401466",
    appId: "1:982156401466:web:4b8167ae3b676f8b3ece03"
};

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
