# Caja Belén — punto de venta

Sistema de caja para Panadería Belén. Es un proyecto aparte del catálogo de precios, pero usa **la misma base de datos de Firebase**: los productos, precios, códigos de barra y stock son los mismos en los dos.

Solo entran **4 cuentas fijas** (ninguna cuenta del admin del catálogo puede entrar a la caja):

| Cuenta | Qué hace |
|---|---|
| `caja1@belen.cl` | **Caja 1**: elige el turno, vende, hace retiros y cierra su caja. |
| `caja2@belen.cl` | **Caja 2**: se habilita cuando la Caja 1 abre; vende, hace retiros y cierra su caja. |
| `jessica@belen.cl` | **Jefa**: entra directo al panel (ventas, cajas abiertas, cierres, retiros con sus fotos, stock). No vende. |
| `celular@belen.cl` | **Celular del negocio**: solo la app de retiros (repositorio aparte `retiros-belen`) para confirmar retiros con la foto de la boleta. |

Los correos están en `js/config.js` y en `firestore.rules`; si se cambia uno, hay que cambiarlo en los dos.

## Probarlo sin tocar datos reales

Abre la página con `?demo` al final (por ejemplo `https://.../index.html?demo`) o toca **"Practicar en modo demostración"**. La demo copia los **productos reales del catálogo** (con sus fotos y precios) cada vez que se abre, pero todo lo que se vende o cambia se guarda solo en ese equipo. Sirve para enseñarles a las cajeras.

## Puesta en marcha (una sola vez)

1. **Reglas de seguridad de Firebase.** En la consola de Firebase → *Firestore Database* → *Reglas*, reemplaza el contenido por el del archivo [`firestore.rules`](firestore.rules) y toca **Publicar**. Sin esto, la caja no puede guardar ventas.
   - Mantiene el catálogo igual que antes: cualquiera ve los precios y solo personas con cuenta los editan.
2. **Crear las 3 cuentas que faltan.** En Firebase → *Authentication* → *Users* → **Add user**, crea `caja1@belen.cl`, `caja2@belen.cl` y `celular@belen.cl`, cada una con su contraseña. La jefa usa su cuenta que ya existe, `jessica@belen.cl`.
3. **Celular del negocio.** En ese celular abre https://jordanloaiza87-coder.github.io/retiros-belen/ (app de retiros, repositorio aparte `retiros-belen`), entra con `celular@belen.cl` y en el menú del navegador toca **Agregar a pantalla de inicio**. Queda como una aplicación.
4. **Precios.** En la caja, **solo la jefa** los cambia, en *Panel → Stock* (escribe el precio nuevo y toca *Guardar*). Cambia también en el catálogo y queda en su historial. Las cajas no pueden cambiar precios.
5. **Stock.** Se anota y corrige **solo en la aplicación del catálogo**: en *Agregar / Editar Producto* (campo Stock, obligatorio) o en *Agregar Stock* desde el celular. Cada venta lo descuenta sola. En la caja, *Panel → Stock* es solo para consultar.
6. **Pan, frutas y verduras por kilo.** En el admin del catálogo, al agregar o editar el producto marca *Se vende por kilo*. Su precio pasa a ser el precio por kilo.

## Cajas y turnos

- Hay **dos cajas**: la **Caja 1** (principal) y la **Caja 2**. Cada una entra con su propia cuenta y abre siempre su caja.
- La **Caja 2 se habilita solo cuando la Caja 1 ya está abierta** con su monto inicial. Una misma caja no se puede abrir dos veces a la vez.
- El **turno** (mañana o tarde) se elige al abrir la **Caja 1** (antes de las 14:00 se propone mañana). La **Caja 2** no lo pregunta: trabaja en el mismo turno de la Caja 1.
- Cada venta queda registrada con su caja.
- En **Panel → Cierres de caja** se ve el total del día y luego el **turno mañana** y el **turno tarde**, cada uno con el total de las dos cajas y el cuadre de cada caja (las que siguen abiertas aparecen como *En curso*).

## Retiros (pagar a un proveedor con dinero de la caja)

1. En la caja toca **Retiro**, escribe el monto y a quién se le paga, y toca **Anotar retiro**. Todavía **no** se descuenta de la caja (pero ese monto queda reservado y no se puede volver a sacar).
2. El retiro queda **Esperando foto**. En el **celular del negocio** (app de retiros) aparece al instante: toca **Sacar foto de la boleta**, revisa la foto y toca **Enviar y confirmar**.
3. El retiro pasa a **Confirmado**, recién ahí **se descuenta del efectivo** que debería haber en la caja, y la caja avisa.
- **No se puede cerrar la caja** mientras un retiro espera foto. Si se anotó mal, la caja puede **anularlo** mientras espera la foto (después ya no).
- La jefa ve todo en **Panel → Retiros** (con la foto de cada boleta), en el **Resumen** y en la columna *Retiros* de **Cierres de caja**.
- En modo demostración se prueba abriendo la caja con `?demo` y, en otra pestaña del mismo navegador, https://jordanloaiza87-coder.github.io/retiros-belen/?demo.

## Balanza

La caja acepta tres formas de pesar:

| Forma | Qué se necesita | Cómo funciona |
|---|---|---|
| **A mano** | Nada | Al elegir un producto por kilo, la cajera escribe los gramos que marca la balanza. |
| **Balanza conectada al PC** | Balanza con salida de datos (RS-232 o USB) y Chrome o Edge | Botón **Balanza** en la barra → elegir el puerto. El peso aparece solo al agregar el producto. Velocidad en *Panel → Balanza*. |
| **Balanza etiquetadora** | Balanza que imprime etiquetas con código de barras | La etiqueta (empieza con 2) se escanea como cualquier producto y trae el peso o el precio. (Opción para el futuro: hoy las frutas y verduras se buscan por nombre en la caja.) El formato se ajusta y se prueba en *Panel → Balanza*. |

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

- `index.html` — todas las pantallas de la caja y el panel.
- La app del celular del negocio (confirmar retiros con foto) está en otro repositorio: `retiros-belen`.
- `sw.js` guarda el programa en el computador para que **abra y funcione sin internet**. Las ventas, retiros, aperturas y cierres hechos sin conexión quedan guardados en el equipo y se suben solos al volver internet (arriba se ve *Sin internet · N cambios guardados* y luego *Subiendo...*). Para entrar por primera vez en un equipo sí se necesita internet; sin conexión no hay que cerrar sesión.
- `manifest.webmanifest`, `js/instalar.js` — permiten instalar la caja como programa en el computador (botón **Instalar la caja en este computador** en la pantalla de entrada, o en Chrome/Edge el ícono de instalar de la barra de direcciones).
- `js/retiros.js` — retiros en la caja.
- `js/datos.js` — conexión con Firebase y modo demostración.
- `js/caja.js` — venta y cobro. `js/cierre.js` — cierre de caja. `js/panel.js` — panel de la jefa.
- `js/balanza.js` — lectura de balanza y etiquetas. `js/config.js` — conexión y valores por defecto.
- `css/estilos.css` — diseño.

## Al hacer cambios en el código

En `index.html` hay un bloque `importmap` y el enlace a `css/estilos.css` con `?v=N`. Al cambiar cualquier archivo, sube ese número en todos (por ejemplo de `?v=4` a `?v=5`) para que los navegadores descarguen la versión nueva completa.
