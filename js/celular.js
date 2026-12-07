// App del celular del negocio: solo confirma retiros de caja con la foto de la boleta.
import { crearApi, MODO_DEMO } from './datos.js';
import { $, esc, pesos, hora, aviso, inicioDia } from './util.js';

const DIA = 24 * 60 * 60 * 1000;
let api = null;
let usuario = null;
let pendientes = [];
let confirmadosHoy = [];
let fotos = {};          // retiroId -> foto comprimida (data URL) lista para enviar
let enviando = {};       // retiroId -> true mientras se envía
let subs = [];
let idFotoActual = null; // retiro al que pertenece la foto que se está sacando

function mostrarVista(id) {
    document.querySelectorAll('.vista').forEach(v => v.classList.toggle('activa', v.id === id));
    if (id !== 'vista-cargando' && window.ocultarSplash) window.ocultarSplash();
}

// Achica la foto para que pese poco (cabe en la base de datos y sube rápido con datos móviles)
function comprimirFoto(archivo) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(archivo);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            let lado = 1400, calidad = 0.72, resultado = '';
            for (let intento = 0; intento < 8; intento++) {
                const escala = Math.min(1, lado / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * escala);
                c.height = Math.round(img.height * escala);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                resultado = c.toDataURL('image/jpeg', calidad);
                if (resultado.length < 700000) return resolve(resultado);
                lado = Math.round(lado * 0.85);
                calidad = Math.max(0.45, calidad - 0.07);
            }
            resolve(resultado);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la foto.')); };
        img.src = url;
    });
}

function tarjetaPendiente(r) {
    const foto = fotos[r.id];
    const ocupado = enviando[r.id];
    return `<article class="cel-retiro" data-id="${esc(r.id)}">
        <div class="cel-retiro-cab"><b>${pesos(r.monto)}</b><small>Caja ${r.caja || 1} · ${hora(r.ts)}</small></div>
        <p class="cel-retiro-prov">${esc(r.proveedor)}</p>
        <small>Anotado por ${esc(r.cajeraNombre || 'la caja')}${r.jornada ? ' · turno ' + esc(r.jornada) : ''}</small>
        ${foto ? `
            <div class="cel-vista-previa"><img src="${foto}" alt="Foto de la boleta"></div>
            <div class="cel-botones">
                <button type="button" class="btn btn-borde" data-sacar="${esc(r.id)}">Sacar otra</button>
                <button type="button" class="btn btn-cobrar" data-enviar="${esc(r.id)}" ${ocupado ? 'disabled' : ''}>${ocupado ? 'Enviando...' : 'Enviar y confirmar'}</button>
            </div>`
        : `<button type="button" class="btn cel-btn-foto" data-sacar="${esc(r.id)}">Sacar foto de la boleta</button>`}
        <p class="cel-estado" id="estado-${esc(r.id)}"></p>
    </article>`;
}

function pintar() {
    $('#lista-pendientes').innerHTML = pendientes.length
        ? pendientes.map(tarjetaPendiente).join('')
        : '<div class="cel-vacio">No hay retiros esperando foto.</div>';
    $('#lista-confirmados').innerHTML = confirmadosHoy.length
        ? confirmadosHoy.map(r => `<article class="cel-retiro confirmado">
            <div class="cel-retiro-cab"><b>${pesos(r.monto)}</b><small>Caja ${r.caja || 1} · ${hora(r.ts)}</small></div>
            <p class="cel-retiro-prov">${esc(r.proveedor)}</p>
            <small class="cel-ok">Confirmado con foto${r.fotoTs ? ' a las ' + hora(r.fotoTs) : ''}</small>
        </article>`).join('')
        : '<div class="cel-vacio">Todavía no hay retiros confirmados hoy.</div>';
}

async function enviar(id) {
    const r = pendientes.find(x => x.id === id);
    if (!r || !fotos[id] || enviando[id]) return;
    enviando[id] = true;
    pintar();
    try {
        const envio = api.confirmarRetiro(r, fotos[id], usuario);
        const resultado = await Promise.race([envio.then(() => 'ok'), new Promise(res => setTimeout(() => res('lento'), 12000))]);
        if (resultado === 'lento') {
            aviso('Sin buena señal: la foto se enviará sola apenas haya internet. No cierres la app.', 'info');
            await envio;
        }
        delete fotos[id];
        aviso(`Retiro de ${pesos(r.monto)} confirmado`);
    } catch (err) {
        console.error(err);
        aviso(err.code === 'permission-denied'
            ? 'No se pudo confirmar: el retiro ya fue anulado o confirmado en la caja.'
            : 'No se pudo enviar la foto: ' + (err.code || err.message), 'error');
    } finally {
        delete enviando[id];
        pintar();
    }
}

function dejarDeEscuchar() {
    subs.forEach(fn => fn && fn());
    subs = [];
}

async function iniciar() {
    api = await crearApi();
    if (MODO_DEMO) {
        $('#login-real').hidden = true;
        $('#login-demo').hidden = false;
        $('#cel-sub').textContent = 'Celular del negocio · DEMO';
    }

    api.alCambiarSesion(async (cuenta) => {
        dejarDeEscuchar();
        if (!cuenta) { usuario = null; mostrarVista('vista-login'); return; }
        const perfil = await api.perfil(cuenta);
        if (!perfil || perfil.rol !== 'celular') {
            await api.salir();
            $('#login-error').textContent = 'Esta aplicación es solo para la cuenta del celular del negocio.';
            return;
        }
        usuario = perfil;
        mostrarVista('vista-app');
        subs.push(api.escucharRetirosPendientes((lista, err) => {
            if (err) { aviso('No se pudieron cargar los retiros. Revisa las reglas de Firebase.', 'error'); return; }
            pendientes = lista;
            Object.keys(fotos).forEach(id => { if (!lista.some(r => r.id === id)) delete fotos[id]; });
            pintar();
        }));
        const hoy = inicioDia();
        subs.push(api.escucharRetiros(hoy, hoy + DIA, (lista) => {
            confirmadosHoy = lista.filter(r => r.estado === 'confirmado');
            pintar();
        }));
    });

    $('#form-login').addEventListener('submit', async (e) => {
        e.preventDefault();
        $('#login-error').textContent = '';
        try {
            await api.entrar($('#login-email').value.trim(), $('#login-clave').value);
        } catch (err) {
            const c = err.code || '';
            $('#login-error').textContent = c.includes('invalid') || c.includes('wrong') || c.includes('not-found')
                ? 'Correo o contraseña incorrectos.' : 'No se pudo entrar. Revisa la conexión.';
        }
    });
    $('#btn-demo').addEventListener('click', () => api.entrar('celular@belen.cl'));
    $('#btn-salir').addEventListener('click', async () => { if (confirm('¿Salir?')) await api.salir(); });

    // Un solo selector de foto fijo (no se pierde aunque la lista se actualice con la cámara abierta)
    const inputFoto = $('#foto-input');
    inputFoto.addEventListener('change', async () => {
        const id = idFotoActual;
        const archivo = inputFoto.files && inputFoto.files[0];
        inputFoto.value = '';
        if (!id || !archivo) return;
        const estadoEl = $('#estado-' + CSS.escape(id));
        if (estadoEl) estadoEl.textContent = 'Preparando la foto...';
        try {
            fotos[id] = await comprimirFoto(archivo);
            pintar();
        } catch (err) {
            const el = $('#estado-' + CSS.escape(id));
            if (el) el.textContent = err.message;
        }
    });
    $('#lista-pendientes').addEventListener('click', (e) => {
        const sacar = e.target.closest('[data-sacar]');
        if (sacar) { idFotoActual = sacar.dataset.sacar; inputFoto.click(); return; }
        const b = e.target.closest('[data-enviar]');
        if (b) enviar(b.dataset.enviar);
    });
}

iniciar().catch(err => {
    console.error(err);
    if (window.mostrarErrorSplash) window.mostrarErrorSplash('No se pudo abrir. Revisa la conexión a internet y recarga.');
    document.querySelector('#vista-cargando p').textContent = 'No se pudo abrir. Revisa la conexión a internet y recarga.';
});
