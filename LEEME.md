# Caja Belén — punto de venta

Sistema de caja para Panadería Belén. Es un proyecto aparte del catálogo de precios, pero usa **la misma base de datos de Firebase**: los productos, precios, códigos de barra y stock son los mismos en los dos.

- **Cajeras:** venden con el lector de códigos, cobran en efectivo o débito y cierran su caja.
- **Jefa:** además ve desde cualquier lugar el panel con ventas del día, cajas abiertas, cierres con diferencias, stock y equipo.

## Probarlo sin tocar datos reales

Abre la página con `?demo` al final (por ejemplo `https://.../index.html?demo`) o toca **"Practicar en modo demostración"**. Todo se guarda solo en ese equipo. Sirve para enseñarles a las cajeras.

## Puesta en marcha (una sola vez)

1. **Reglas de seguridad de Firebase.** En la consola de Firebase → *Firestore Database* → *Reglas*, reemplaza el contenido por el del archivo [`firestore.rules`](firestore.rules) y toca **Publicar**. Sin esto, la caja no puede guardar ventas.
   - Mantiene el catálogo igual que antes: cualquiera ve los precios y solo personas con cuenta los editan.
2. **Primera cuenta = jefa.** La primera persona que entra a la caja con una cuenta del admin del catálogo queda registrada como **jefa**.
3. **Cuentas de las cajeras.** La jefa entra a **Panel → Equipo → + Agregar cajera** y crea un correo y contraseña para cada una.
4. **Stock.** Se anota y corrige **solo en la aplicación del catálogo**: en *Agregar / Editar Producto* (campo Stock, obligatorio) o en *Agregar Stock* desde el celular. Cada venta lo descuenta sola. En la caja, *Panel → Stock* es solo para consultar.
5. **Pan, frutas y verduras por kilo.** En el admin del catálogo, al agregar o editar el producto marca *Se vende por kilo*. Su precio pasa a ser el precio por kilo.

## Cajas y turnos

- Hay **dos cajas**: la **Caja 1** (principal) y la **Caja 2**.
- La **Caja 2 se habilita solo cuando la Caja 1 ya está abierta** con su monto inicial. Una misma caja no se puede abrir dos veces a la vez.
- El **turno** (mañana o tarde) se elige al abrir la **Caja 1** (antes de las 14:00 se propone mañana). La **Caja 2** no lo pregunta: trabaja en el mismo turno de la Caja 1.
- Cada venta queda registrada con su caja.
- En **Panel → Cierres de caja** se ve el total del día y luego el **turno mañana** y el **turno tarde**, cada uno con el total de las dos cajas y el cuadre de cada caja (las que siguen abiertas aparecen como *En curso*).

## Balanza

La caja acepta tres formas de pesar:

| Forma | Qué se necesita | Cómo funciona |
|---|---|---|
| **A mano** | Nada | Al elegir un producto por kilo, la cajera escribe los gramos que marca la balanza. |
| **Balanza conectada al PC** | Balanza con salida de datos (RS-232 o USB) y Chrome o Edge | Botón **Balanza** en la barra → elegir el puerto. El peso aparece solo al agregar el producto. Velocidad en *Panel → Balanza*. |
| **Balanza etiquetadora** | Balanza que imprime etiquetas con código de barras | La etiqueta (empieza con 2) se escanea como cualquier producto y trae el peso o el precio. Cada producto necesita su **código de balanza (PLU)**, que se anota en el admin del catálogo (Agregar / Editar Producto). El formato se ajusta y se prueba en *Panel → Balanza*. |

## Atajos de la caja

- **Enter**: agrega el producto escaneado o el elegido en la lista.
- **Flechas ↑ ↓**: eligen en la lista.
- **3\*** antes del código: vende 3 unidades (por ejemplo `3*7801610001196`).
- **Sin stock**: la caja no deja vender más unidades (o kilos) de las que hay en stock. Los productos que aparecen "Sin stock" o "Sin stock anotado" no se pueden agregar hasta que se les anote stock desde el admin del catálogo (editar producto o Agregar Stock en el celular).
- **Código no registrado**: si se escanea un código que ningún producto tiene, la caja pide elegir el producto. Se puede guardar el código en ese producto (queda también en el catálogo) o solo venderlo esa vez.
- **F2**: cobrar. En la ventana de cobro, **1 / 2** eligen efectivo o débito.
- **Esc**: cierra la ventana abierta.

## Sin internet

Si se corta internet, la caja sigue vendiendo: las ventas se guardan en el equipo y se envían solas cuando vuelve la conexión (la barra muestra "Sin internet").

## Archivos

- `index.html` — todas las pantallas.
- `js/datos.js` — conexión con Firebase y modo demostración.
- `js/caja.js` — venta y cobro. `js/cierre.js` — cierre de caja. `js/panel.js` — panel de la jefa.
- `js/balanza.js` — lectura de balanza y etiquetas. `js/config.js` — conexión y valores por defecto.
- `css/estilos.css` — diseño.

## Al hacer cambios en el código

En `index.html` hay un bloque `importmap` y el enlace a `css/estilos.css` con `?v=N`. Al cambiar cualquier archivo, sube ese número en todos (por ejemplo de `?v=4` a `?v=5`) para que los navegadores descarguen la versión nueva completa.
