/* Pedidos Unidad Dental — App instalable (PWA)
 * TONS: catálogo con fotos → carrito → solicitud a bodega dental → seguimiento.
 * Administradores: bandeja de bodega, corte mensual (planillas Droguería / Bodega Central), recepción de despachos,
 * catálogo AVIS, usuarios con vigencia y configuración.
 */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const LS = { get: (k, d) => { try { const v = localStorage.getItem('pd_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
               set: (k, v) => { try { localStorage.setItem('pd_' + k, JSON.stringify(v)); } catch (e) {} },
               del: k => { try { localStorage.removeItem('pd_' + k); } catch (e) {} } };
  const S = { token: LS.get('token', ''), usuario: LS.get('usuario', null), vista: '', carrito: LS.get('carrito', {}), catalogo: LS.get('catalogo', []),
              catTs: 0, cat: 'Todas', q: '', inicio: null, fotos: {}, filtro: {}, corte: null, cambiosCorte: {}, recep: null, cambiosRecep: {}, od: null, admin: null, instalar: null };
  const $ = s => document.querySelector(s);
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (v === null || v === undefined || v === '') ? '' : (Math.round(Number(v) * 100) / 100).toLocaleString('es-CL');
  const fecha = (iso, hora) => { if (!iso) return ''; const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/); if (!m) return iso; return m[3] + '/' + m[2] + '/' + m[1] + (hora && m[4] ? ' ' + m[4] + ':' + m[5] : ''); };
  const hoyISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const APP_VERSION = '1.9.7';
  const esAdmin = () => S.usuario && S.usuario.rol === 'ADMIN';
  const puede = p => !!(S.usuario && (S.usuario.permisos || (S.usuario.rol === 'ADMIN' ? ['PEDIR', 'SOLICITUDES', 'RECEPCION', 'CORTE', 'CONSOLIDADO', 'CATALOGO', 'REPORTES', 'PLAZOS'] : ['PEDIR'])).includes(p));
  const esGestor = () => S.usuario && S.usuario.rol !== 'USUARIO';
  const ROL_NOMBRE = { ADMIN: 'Administrador', BODEGA: 'Encargada de bodega', USUARIO: 'Usuario' };

  /* ---------------- Comunicación con Apps Script ---------------- */
  let pendientes = 0;
  function cargando(on) {
    pendientes += on ? 1 : -1;
    let el = $('#cargando');
    if (pendientes > 0 && !el) { el = document.createElement('div'); el.id = 'cargando'; el.className = 'cargando'; el.innerHTML = '<div><div class="spinner"></div><div class="muted">Procesando…</div></div>'; document.body.appendChild(el); }
    if (pendientes <= 0 && el) { el.remove(); pendientes = 0; }
  }
  async function api(accion, datos, opt) {
    opt = opt || {};
    if (!CFG.API_URL || /PEGAR_AQUI/.test(CFG.API_URL)) throw new Error('La app no está configurada: falta la URL de Apps Script en config.js.');
    if (!opt.silencioso) cargando(true);
    try {
      const r = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ accion, token: S.token, datos: datos || {} }) });
      const j = await r.json();
      if (!j.ok) {
        if (/SESION_INVALIDA/.test(j.error)) { cerrarSesionLocal(); toast(j.error.replace('SESION_INVALIDA', 'Su sesión terminó').replace(/^: /, ''), true); throw new Error('_sesion'); }
        if (/CAMBIO_CLAVE_REQUERIDO/.test(j.error)) { S.usuario.debe_cambiar_clave = 'SI'; LS.set('usuario', S.usuario); render(); throw new Error('_clave'); }
        throw new Error(j.error);
      }
      return j.datos;
    } catch (e) {
      if (e.message === '_sesion' || e.message === '_clave') throw e;
      if (e instanceof TypeError) throw new Error('Sin conexión con el servidor. Revise su internet e intente nuevamente.');
      throw e;
    } finally { if (!opt.silencioso) cargando(false); }
  }
  function toast(msg, error) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (error ? ' error' : '');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.className = 'toast oculto', error ? 6000 : 3000);
  }
  async function intentar(fn) { try { return await fn(); } catch (e) { if (e.message !== '_sesion' && e.message !== '_clave') toast(e.message, true); } }
  function modal(html) { const m = $('#modal'); m.innerHTML = '<div class="caja">' + html + '</div>'; m.classList.remove('oculto'); m.onclick = e => { if (e.target === m) cerrarModal(); }; }
  function cerrarModal() { const m = $('#modal'); m.classList.add('oculto'); m.innerHTML = ''; }
  function leerArchivo(file) { return new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(file); }); }
  async function reducirImagen(file) {
    const url = await leerArchivo(file);  // File o Blob
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error('No se pudo leer la imagen.')); i.src = url; });
    let lado = 640, q = 0.8, out = '';
    for (let k = 0; k < 12; k++) {
      const esc_ = Math.min(1, lado / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * esc_); c.height = Math.round(img.height * esc_);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      out = c.toDataURL('image/jpeg', q);
      if (out.length < 45000) return out;
      if (q > 0.5) q -= 0.1; else lado = Math.round(lado * 0.82);
    }
    return out;
  }

  /* ---------------- Sesión ---------------- */
  function cerrarSesionLocal() { S.token = ''; S.usuario = null; S.inicio = null; LS.del('token'); LS.del('usuario'); render(); }
  async function login(e) {
    e.preventDefault();
    const usuario = $('#lu').value.trim(), clave = $('#lc').value;
    await intentar(async () => {
      const r = await api('login', { usuario, clave });
      S.token = r.token; S.usuario = r.usuario; LS.set('token', r.token); LS.set('usuario', r.usuario);
      S.vista = navItems()[0][0];
      render();
    });
  }
  async function logout() {
    try { await api('logout', {}, { silencioso: true }); } catch (e) {}
    cerrarSesionLocal();
  }
  async function cambiarClave(e) {
    e.preventDefault();
    const actual = $('#ca').value, nueva = $('#cn').value, rep = $('#cr').value;
    if (nueva !== rep) return toast('La nueva clave y su repetición no coinciden.', true);
    await intentar(async () => {
      await api('cambiarClave', { actual, nueva });
      S.usuario.debe_cambiar_clave = 'NO'; LS.set('usuario', S.usuario); cerrarModal();
      toast('Clave actualizada.'); render();
    });
  }
  function formClave(obligatorio) {
    return `<form onsubmit="App.cambiarClave(event)">
      ${obligatorio ? '<p class="muted">Por seguridad, cree una clave personal antes de continuar. Use al menos 6 caracteres combinando letras y números.</p>' : ''}
      <label>Clave actual${obligatorio ? ' (la temporal que le entregaron)' : ''}</label><input id="ca" type="password" autocomplete="current-password" required>
      <label>Nueva clave</label><input id="cn" type="password" autocomplete="new-password" required minlength="6">
      <label>Repita la nueva clave</label><input id="cr" type="password" autocomplete="new-password" required minlength="6">
      <p><button class="btn bloque">Guardar clave</button></p></form>`;
  }

  /* ---------------- Estructura ---------------- */
  const NAV_USUARIO = [['catalogo', '🦷', 'Pedir'], ['carrito', '🛒', 'Carrito'], ['mis', '📋', 'Mis pedidos'], ['perfil', '👤', 'Perfil']];
  function navItems() {
    if (!esGestor()) return NAV_USUARIO;
    const l = [];
    if (puede('SOLICITUDES')) l.push(['bandeja', '📥', 'Solicitudes']);
    if (puede('CORTE')) l.push(['corte', '📊', 'Corte']);
    else if (puede('CONSOLIDADO')) l.push(['consolidado', '📊', 'Consolidación']);
    if (puede('RECEPCION')) l.push(['recepcion', '🚚', 'Recepción']);
    if (puede('CATALOGO')) l.push(['catadmin', '🗂️', 'Catálogo']);
    if (l.length < 4 && puede('PEDIR')) l.push(['catalogo', '🦷', 'Pedir']);
    l.push(['mas', '☰', 'Más']);
    return l;
  }
  const TITULOS = { catalogo: 'Solicitar insumos', carrito: 'Mi solicitud', mis: 'Mis pedidos', perfil: 'Mi perfil', bandeja: 'Solicitudes a bodega', corte: 'Corte y pedidos',
    recepcion: 'Recepción de despachos', catadmin: 'Catálogo AVIS', usuarios: 'Usuarios y permisos', config: 'Configuración', mas: 'Más opciones',
    plazos: 'Plazos de pedido', reportes: 'Consumo y cumplimiento', consolidado: 'Consolidación solo de la App', preparar: 'Preparación semanal', guias: 'Guías de despacho AVIS', calendario: 'Calendario de abastecimiento', desempeno: 'Desempeño en pedidos' };

  function render() {
    const app = $('#app');
    if (!S.token || !S.usuario) {
      app.innerHTML = `<div class="login"><div class="tarjeta"><img src="icons/icon-192.png" alt=""><h1>${esc(CFG.NOMBRE || 'Pedidos Dental')}</h1>
        <p class="muted">${esc(CFG.UNIDAD || '')}</p>
        <form onsubmit="App.login(event)"><label>Usuario</label><input id="lu" type="text" autocomplete="username" autocapitalize="none" required>
        <label>Clave</label><input id="lc" type="password" autocomplete="current-password" required>
        <p><button class="btn bloque">Ingresar</button></p></form>
        <p class="muted pequeno">¿Olvidó su clave? Pida a un administrador que la restablezca.</p></div></div>`;
      return;
    }
    if (S.usuario.debe_cambiar_clave === 'SI') {
      app.innerHTML = `<div class="login"><div class="tarjeta"><img src="icons/icon-192.png" alt=""><h1>Cree su clave</h1><p class="muted">${esc(S.usuario.nombre)}</p>${formClave(true)}
        <p><button class="btn sec bloque" onclick="App.logout()">Salir</button></p></div></div>`;
      return;
    }
    const nav = navItems();
    if (!S.vista) S.vista = nav[0][0];
    const nCarro = Object.keys(S.carrito).length;
    const badge = v => v === 'carrito' && nCarro ? `<span class="badge">${nCarro}</span>` : (v === 'bandeja' && S.inicio && S.inicio.pendientes ? `<span class="badge">${S.inicio.pendientes}</span>` : '');
    const enNav = nav.map(n => n[0]);
    const vistaNav = (S.vista === 'preparar' || S.vista === 'guias') && enNav.includes('bandeja') ? 'bandeja' : S.vista;
    const activo = v => (vistaNav === v || (v === 'mas' && !enNav.includes(vistaNav) && esGestor()) ? 'activo' : '');
    app.innerHTML = `<header class="top"><h1>${esc(TITULOS[S.vista] || '')}<span class="sub">${esc(S.usuario.nombre)}${esGestor() ? ' · ' + ROL_NOMBRE[S.usuario.rol] : ''}</span></h1>
      <button onclick="App.refrescar()" title="Actualizar">⟳</button></header>
      <main id="vista"></main>
      <nav class="abajo">${nav.map(n => `<button class="${activo(n[0])}" onclick="App.ir('${n[0]}')"><span class="i">${n[1]}</span>${n[2]}${badge(n[0])}</button>`).join('')}</nav>`;
    const fn = VISTAS[S.vista]; if (fn) fn();
  }
  function ir(v) { S.vista = v; window.scrollTo(0, 0); render(); }
  function refrescar() { S.catTs = 0; S.inicio = null; render(); cargarInicio(); }
  async function cargarInicio() {
    try { S.inicio = await api('inicio', {}, { silencioso: true }); S.usuario = S.inicio.usuario; LS.set('usuario', S.usuario); if (puede('SOLICITUDES')) actualizarBadges(); pintarBannerPlazo(); } catch (e) {}
  }
  function actualizarBadges() {
    const b = document.querySelector('nav.abajo button:first-child'); if (!b || !S.inicio) return;
    const x = b.querySelector('.badge'); if (x) x.remove();
    if (S.inicio.pendientes) b.insertAdjacentHTML('beforeend', `<span class="badge">${S.inicio.pendientes}</span>`);
  }
  const V = html => { const v = $('#vista'); if (v) v.innerHTML = html; };

  /* ================= TONS: catálogo y carrito ================= */
  async function vCatalogo() {
    if (!S.catalogo.length || Date.now() - S.catTs > 600000) {
      V('<div class="vacio"><div class="spinner"></div>Cargando catálogo…</div>');
      await intentar(async () => { S.catalogo = await api('catalogo', {}, { silencioso: true }); S.catTs = Date.now(); LS.set('catalogo', S.catalogo); });
      if (S.vista !== 'catalogo') return;
    }
    const cats = ['Todas'].concat([...new Set(S.catalogo.map(p => p.categoria))].sort());
    if (!S.inicio) cargarInicio();
    V(`<div id="bannerPlazo">${bannerPlazo()}</div><div class="buscador"><input type="search" id="q" placeholder="Buscar producto (ej: guante, composite, lima)…" value="${esc(S.q)}" oninput="App.buscar(this.value)">
      <div class="chips" style="margin-top:8px">${cats.map(c => `<button class="chip ${S.cat === c ? 'activo' : ''}" onclick="App.categoria('${esc(c)}')">${esc(c)}</button>`).join('')}</div></div>
      <div id="lista"></div><div id="carroFlot"></div>`);
    pintarLista(); pintarCarroFlotante();
  }
  const fh = iso => fecha(iso, true).replace(/\/\d{4}/, '');
  const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const dia = iso => { const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? DIAS[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] + ' ' : ''; };
  function bannerPlazo() {
    const p = S.inicio && S.inicio.plazo;
    if (!p || !p.control) return '';
    if (p.en_plazo === 'SI') return `<div class="tarjeta" style="border-left:5px solid var(--verde);border-radius:0 12px 12px 0;padding:10px 14px"><b style="color:var(--verde)">Plazo abierto</b> · ${esc(p.actual.nombre)}<br><span class="muted">Envíe su solicitud antes del <b>${dia(p.actual.cierre)}${fh(p.actual.cierre)}</b></span></div>`;
    return `<div class="tarjeta" style="border-left:5px solid var(--rojo);border-radius:0 12px 12px 0;padding:10px 14px"><b style="color:var(--rojo)">Fuera de plazo</b>${p.proximo ? `<br><span class="muted">Próximo plazo: abre el ${dia(p.proximo.apertura)}${fh(p.proximo.apertura)} y cierra el ${dia(p.proximo.cierre)}${fh(p.proximo.cierre)}</span>` : ''}
      <br><span class="pequeno">${p.modo === 'BLOQUEAR' ? 'Solo se aceptan solicitudes <b>urgentes</b> con el motivo escrito.' : 'Puede enviar igual, pero la solicitud quedará registrada <b>fuera de plazo</b>.'}</span></div>`;
  }
  function pintarBannerPlazo() { const b = $('#bannerPlazo'); if (b) b.innerHTML = bannerPlazo(); }

  function normal(s) { return String(s).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  /* Unidad de pedido: los productos que la planilla pide por caja se piden por caja (se guarda en unidades AVIS). */
  const esPack = p => p && p.factor > 1 && p.unidad_pack;
  const modoDe = id => { const c = S.carrito[id]; if (c) return c.modo || 'unidad'; const p = S.catalogo.find(x => x.id === id); return esPack(p) ? ((S.modos || {})[id] || 'pack') : 'unidad'; };
  const divisor = (p, modo) => modo === 'pack' && esPack(p) ? p.factor : 1;
  function valorMostrado(id) { const c = S.carrito[id]; if (!c) return 0; return Math.round(c.cantidad / divisor(c.p, c.modo || 'unidad') * 100) / 100; }
  function txtCant(n, it) { if (n === null || n === undefined) return ''; return it && it.factor > 1 && it.unidad_pack ? `${n} UD <span class="muted">(${Math.round(n / it.factor * 100) / 100} ${esc(it.unidad_pack)})</span>` : String(n); }
  function cambiarModo(id) {
    const p = S.catalogo.find(x => x.id === id) || (S.carrito[id] && S.carrito[id].p); if (!esPack(p)) return;
    const nuevo = modoDe(id) === 'pack' ? 'unidad' : 'pack';
    S.modos = S.modos || {}; S.modos[id] = nuevo;
    const c = S.carrito[id];
    if (c) { c.modo = nuevo; if (nuevo === 'pack') c.cantidad = Math.ceil(c.cantidad / p.factor) * p.factor; LS.set('carrito', S.carrito); }
    if (S.vista === 'catalogo') { pintarLista(); pintarCarroFlotante(); } else render();
  }
  function lineaUnidad(p) {
    if (!esPack(p)) return '';
    const m = modoDe(p.id);
    return m === 'pack' ? `<small style="color:var(--azul-2)">Se pide por <b>${esc(p.unidad_pack)}</b> (1 = ${p.factor} UD) · <a href="#" onclick="event.preventDefault();App.cambiarModo('${p.id}')">pedir por unidad</a></small>`
      : `<small style="color:var(--amarillo)">Pidiendo por <b>unidad</b> · <a href="#" onclick="event.preventDefault();App.cambiarModo('${p.id}')">pedir por ${esc(p.unidad_pack)}</a></small>`;
  }

  function pintarLista() {
    const q = normal(S.q).split(/\s+/).filter(Boolean);
    const l = S.catalogo.filter(p => (S.cat === 'Todas' || p.categoria === S.cat) && q.every(w => normal(p.nombre).includes(w)));
    const el = $('#lista'); if (!el) return;
    el.innerHTML = l.length ? l.slice(0, 250).map(p => {
      const c = valorMostrado(p.id);
      return `<div class="producto">${p.foto ? `<button class="foto-btn" onclick="App.verFoto('${p.id}')" title="Ver foto">📷</button>` : ''}
        <div class="nom">${esc(p.nombre)}<small>${esc(p.categoria)}</small>${lineaUnidad(p)}</div>
        <div class="stepper"><button onclick="App.sumar('${p.id}',-1)" aria-label="Menos">−</button><input inputmode="numeric" value="${c || ''}" placeholder="0" onchange="App.fijar('${p.id}',this.value)"><button onclick="App.sumar('${p.id}',1)" aria-label="Más">+</button></div></div>`;
    }).join('') + (l.length > 250 ? '<p class="muted">Afine la búsqueda para ver más productos.</p>' : '') : '<div class="vacio">No hay productos con ese criterio.</div>';
  }
  function pintarCarroFlotante() {
    const el = $('#carroFlot'); if (!el) return;
    const n = Object.keys(S.carrito).length;
    el.innerHTML = n ? `<div class="carro-flotante"><button class="btn ok bloque" onclick="App.ir('carrito')">🛒 Revisar solicitud (${n} producto${n > 1 ? 's' : ''})</button></div>` : '';
    const b = esGestor() ? null : [...document.querySelectorAll('nav.abajo button')][1];
    if (b) { const x = b.querySelector('.badge'); if (x) x.remove(); if (n) b.insertAdjacentHTML('beforeend', `<span class="badge">${n}</span>`); }
  }
  function fijar(id, v) {
    const p = S.catalogo.find(x => x.id === id) || (S.carrito[id] && S.carrito[id].p);
    const modo = modoDe(id);
    let c = Math.max(0, Math.min(100000, parseInt(v, 10) || 0)) * divisor(p, modo);
    if (c) S.carrito[id] = { p: { id: p.id, nombre: p.nombre, categoria: p.categoria, foto: p.foto, factor: p.factor || 1, unidad_pack: p.unidad_pack || '' }, cantidad: c, modo }; else delete S.carrito[id];
    LS.set('carrito', S.carrito);
    if (S.vista === 'catalogo') { pintarLista(); pintarCarroFlotante(); } else render();
  }
  function sumar(id, d) { fijar(id, Math.round(valorMostrado(id)) + d); }
  async function verFoto(id) {
    const p = S.catalogo.find(x => x.id === id) || { nombre: '' };
    modal(`<h2>${esc(p.nombre)}</h2><img class="foto" id="fotoImg" alt="Foto del producto"><p><button class="btn sec bloque" onclick="App.cerrarModal()">Cerrar</button></p>`);
    let data = S.fotos[id] || LS.get('foto_' + id, '');
    if (!data) await intentar(async () => { data = (await api('foto', { producto_id: id }, { silencioso: true })).data; });
    if (data) { S.fotos[id] = data; LS.set('foto_' + id, data); const i = $('#fotoImg'); if (i) i.src = data; }
    else { const i = $('#fotoImg'); if (i) i.replaceWith(Object.assign(document.createElement('p'), { className: 'muted', textContent: 'Este producto aún no tiene foto.' })); }
  }

  function vCarrito() {
    const items = Object.values(S.carrito);
    if (!items.length) return V('<div class="vacio">Su solicitud está vacía.<br><br><button class="btn" onclick="App.ir(\'catalogo\')">Ir al catálogo</button></div>');
    const boxes = (S.inicio && S.inicio.boxes) || [];
    const pz = S.inicio && S.inicio.plazo, bloqueo = pz && pz.control && pz.en_plazo === 'NO' && pz.modo === 'BLOQUEAR';
    V(`<div id="bannerPlazo">${bannerPlazo()}</div><div class="tarjeta"><h2>Productos (${items.length})</h2>
      ${items.map(i => `<div class="producto" style="box-shadow:none;border:1px solid var(--borde)"><div class="nom">${esc(i.p.nombre)}${lineaUnidad(i.p)}${(i.modo || 'unidad') === 'pack' ? `<small>= ${i.cantidad} UD para bodega</small>` : ''}</div>
        <div class="stepper"><button onclick="App.sumar('${i.p.id}',-1)">−</button><input inputmode="numeric" value="${valorMostrado(i.p.id)}" onchange="App.fijar('${i.p.id}',this.value)"><button onclick="App.sumar('${i.p.id}',1)">+</button></div></div>`).join('')}
      <p class="muted pequeno">Los productos marcados “Se pide por CJ / CAJAS” se piden por caja; el resto, por unidad. Bodega recibe la cantidad en unidades AVIS.</p></div>
      <div class="tarjeta"><h2>Datos de la solicitud</h2>
        <label>Lugar de entrega</label><select id="sbox">${boxes.map(b => `<option>${esc(b)}</option>`).join('')}<option value="">Otro / sin especificar</option></select>
        <div class="fila"><div class="col"><label>Turno</label><select id="stur"><option value="">Seleccione…</option>${((S.inicio && S.inicio.turnos) || []).map(t => `<option>${esc(t)}</option>`).join('')}</select></div>
          <div class="col"><label>Programa</label><select id="sprog"><option value="">Seleccione…</option>${((S.inicio && S.inicio.programas) || []).map(t => `<option>${esc(t)}</option>`).join('')}<option value="General">Otro / general</option></select></div></div>
        <label>Prioridad</label><select id="sprio">${bloqueo ? '' : '<option value="NORMAL">Normal</option>'}<option value="URGENTE">Urgente (se necesita hoy)</option></select>
        <label>${bloqueo ? 'Motivo de la urgencia (obligatorio fuera de plazo)' : 'Comentario para bodega (opcional)'}</label><textarea id="scom" maxlength="500" placeholder="Ej: para atención de urgencia del box 12"></textarea>
        <p><button class="btn ok bloque" onclick="App.enviarSolicitud()">Enviar solicitud a bodega</button></p>
        <p><button class="btn sec bloque" onclick="App.vaciarCarrito()">Vaciar</button></p></div>`);
    // se propone lo último que usó esta persona (box, turno y programa)
    const ult = LS.get('ultimaSol', {});
    [['#sbox', ult.box], ['#stur', ult.turno], ['#sprog', ult.programa]].forEach(([q, v]) => { const el = $(q); if (el && v && [...el.options].some(o => o.value === v)) el.value = v; });
    if (!S.inicio) cargarInicio().then(() => { if (S.vista === 'carrito' && S.inicio) { const sel = $('#stur'); if (sel && sel.options.length < 2) vCarrito(); } });
  }
  function vaciarCarrito() { if (confirm('¿Vaciar la solicitud?')) { S.carrito = {}; LS.set('carrito', {}); render(); } }
  async function enviarSolicitud() {
    const items = Object.values(S.carrito).map(i => ({ producto_id: i.p.id, cantidad: i.cantidad }));
    const box = $('#sbox').value, turno = $('#stur').value, programa = $('#sprog').value;
    if ($('#stur').options.length > 1 && !turno) return toast('Indique el turno.', true);
    if ($('#sprog').options.length > 1 && !programa) return toast('Indique el programa.', true);
    await intentar(async () => {
      const r = await api('crearSolicitud', { items, box, turno, programa, prioridad: $('#sprio').value, comentario: $('#scom').value });
      LS.set('ultimaSol', { box, turno, programa });
      S.carrito = {}; LS.set('carrito', {});
      toast('Solicitud ' + r.id + ' enviada a bodega' + (r.en_plazo === 'NO' ? ' (fuera de plazo).' : '.')); S.vista = 'mis'; render();
    });
  }

  const COLOR_EST = { PENDIENTE: 'e-amarillo', ENTREGADA: 'e-verde', PARCIAL: 'e-azul', RECHAZADA: 'e-rojo', ANULADA: 'e-gris' };
  const esExtraItem = i => i.estado === 'REEMPLAZO' || i.estado === 'EXTRA';
  function lineaItemSol(i) {
    if (i.estado === 'REEMPLAZO') return `<div class="item-sol cambio"><span>🔄 ${esc(i.nombre)}<br><span class="pequeno">${esc(i.nota)}</span></span><span>entregado <b>${txtCant(i.entregada, i)}</b></span></div>`;
    if (i.estado === 'EXTRA') return `<div class="item-sol extra"><span>➕ ${esc(i.nombre)}<br><span class="pequeno muted">${esc(i.nota)}</span></span><span>entregado <b>${txtCant(i.entregada, i)}</b></span></div>`;
    const ic = { 'NO ENTREGADO': '❌ ', PARCIAL: '🟡 ', REEMPLAZADO: '🔄 ' }[i.estado] || '';
    return `<div class="item-sol${i.estado === 'NO ENTREGADO' || i.estado === 'PARCIAL' ? ' falta' : ''}"><span>${ic}${esc(i.nombre)}${i.nota ? `<br><span class="pequeno muted">${esc(i.nota)}</span>` : ''}</span><span><b>${txtCant(i.solicitada, i)}</b>${i.entregada !== null ? ' → entregado ' + txtCant(i.entregada, i) : ''}</span></div>`;
  }
  function tarjetaSolicitud(s, admin) {
    return `<div class="tarjeta"><div class="fila entre"><b>${esc(s.id)}</b><span class="estado ${COLOR_EST[s.estado] || 'e-gris'}">${esc(s.estado)}</span></div>
      <div class="muted">${fecha(s.fecha, true)}${admin ? ' · <b>' + esc(s.nombre) + '</b>' : ''}${s.box ? ' · ' + esc(s.box) : ''}${s.turno ? ' · ' + esc(s.turno) : ''}${s.programa ? ' · ' + esc(s.programa) : ''}${s.prioridad === 'URGENTE' ? ' · <span class="estado e-rojo">URGENTE</span>' : ''}${s.en_plazo === 'SI' ? ' · <span class="estado e-verde">En plazo</span>' : (s.en_plazo === 'NO' ? ' · <span class="estado e-amarillo">Fuera de plazo</span>' : '')}</div>
      ${s.comentario ? `<p class="muted">“${esc(s.comentario)}”</p>` : ''}
      ${s.items.map(lineaItemSol).join('')}
      ${s.guia_avis || s.codigo_despacho ? `<p class="muted pequeno">${s.guia_avis ? '📄 Guía AVIS N° ' + esc(s.guia_avis) : ''}${s.guia_avis && s.codigo_despacho ? ' · ' : ''}${s.codigo_despacho ? 'Código de preparación <b>' + esc(s.codigo_despacho) + '</b>' : ''}${s.con_cambios ? ' · <span class="estado e-naranja">con cambio de producto</span>' : ''}</p>` : ''}
      ${s.editado_por ? `<p class="muted pequeno">✏ Editada por ${esc(s.editado_por)} el ${fecha(s.fecha_edicion, true)}</p>` : ''}
      ${s.fecha_atencion ? `<p class="muted pequeno">Atendida por ${esc(s.atendido_por)} el ${fecha(s.fecha_atencion, true)}${s.obs_bodega ? ': ' + esc(s.obs_bodega) : ''}</p>` : ''}
      ${admin ? botonesBandeja(s) : (s.estado === 'PENDIENTE' ? `<button class="btn peligro chico" onclick="App.anular('${s.id}')">Anular solicitud</button>` : '')}</div>`;
  }
  async function vMis() {
    V('<div class="vacio"><div class="spinner"></div></div>');
    await intentar(async () => {
      const l = await api('misSolicitudes', {}, { silencioso: true });
      if (S.vista !== 'mis') return;
      V(l.length ? l.map(s => tarjetaSolicitud(s, false)).join('') : '<div class="vacio">Aún no ha realizado solicitudes.</div>');
    });
  }
  async function anular(id) { if (!confirm('¿Anular la solicitud ' + id + '?')) return; await intentar(async () => { await api('anularSolicitud', { id }); toast('Solicitud anulada.'); render(); }); }

  function vPerfil() {
    const u = S.usuario;
    const vig = { INDEFINIDO: ['e-verde', 'Indefinido'], VIGENTE: ['e-verde', 'Vigente hasta ' + fecha(u.fecha_termino)], POR_VENCER: ['e-amarillo', 'Vence el ' + fecha(u.fecha_termino) + ' (' + u.dias_vigencia + ' días)'] }[u.vigencia] || ['e-gris', u.vigencia];
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.navigator.standalone;
    V(`<div class="tarjeta"><h2>${esc(u.nombre)}</h2><div class="muted">Usuario: <b>${esc(u.usuario)}</b>${u.cargo ? ' · ' + esc(u.cargo) : ''}</div>
      <p>Acceso: <span class="estado ${vig[0]}">${esc(vig[1])}</span></p></div>
      ${S.instalar ? '<div class="tarjeta"><h2>Instalar la app</h2><p class="muted">Instálela para abrirla desde su pantalla de inicio como cualquier aplicación.</p><button class="btn bloque" onclick="App.instalarApp()">Instalar en este teléfono</button></div>' : ''}
      ${ios ? '<div class="tarjeta"><h2>Instalar en iPhone</h2><p class="muted">En Safari toque <b>Compartir</b> (cuadro con flecha) y luego <b>Agregar a pantalla de inicio</b>.</p></div>' : ''}
      <div class="tarjeta"><h2>Cambiar clave</h2>${formClave(false)}</div>
      <button class="btn peligro bloque" onclick="App.logout()">Cerrar sesión</button>`);
  }

  /* ================= ADMIN: bandeja de bodega ================= */
  function botonesBandeja(s) {
    let h = '<div class="fila" style="margin-top:8px">';
    if (s.estado === 'PENDIENTE') h += `<button class="btn chico" onclick="App.atender('${s.id}')">Atender / entregar</button>`;
    else if (s.estado !== 'ANULADA') h += `<button class="btn sec chico" onclick="App.atender('${s.id}')">✍ Corregir entregado</button>`;
    if (s.estado !== 'ANULADA' && puede('SOLICITUDES')) h += `<button class="btn sec chico" onclick="App.editarSolicitudForm('${s.id}')">✏ Editar</button>`;
    if (s.guia_avis && puede('SOLICITUDES')) h += `<button class="btn sec chico" onclick="App.abrirGuiaSalida('${esc(String(s.guia_avis).split(',')[0].trim())}')">📄 Editar guía ${esc(String(s.guia_avis).split(',')[0].trim())}</button>`;
    if (esAdmin()) h += `<button class="btn peligro chico" style="margin-left:auto" title="Eliminar solicitud" onclick="App.eliminarSolicitud('${s.id}')">🗑</button>`;
    return h + '</div>';
  }
  async function vBandeja() {
    const f = S.filtro.bandeja || 'PENDIENTE';
    if (!S.inicio) cargarInicio().then(() => { if (S.vista === 'bandeja') pintarKpis(); });
    V(`<div id="kpis"></div><div class="fila" style="margin:0 0 12px"><button class="btn col" onclick="App.ir('preparar')">🖨 Preparar entregas de la semana</button><button class="btn sec col" onclick="App.ir('guias')">📄 Cargar guías de despacho AVIS</button></div><div class="chips" style="margin-bottom:10px">${[['PENDIENTE', 'Por atender'], ['ENTREGADA', 'Entregadas'], ['PARCIAL', 'Parciales'], ['RECHAZADA', 'Rechazadas'], ['TODAS', 'Todas']].map(x =>
      `<button class="chip ${f === x[0] ? 'activo' : ''}" onclick="App.filtrar('bandeja','${x[0]}')">${x[1]}</button>`).join('')}</div><div id="lb"><div class="vacio"><div class="spinner"></div></div></div>`);
    pintarKpis();
    await intentar(async () => {
      S.bandeja = await api('bandeja', { estado: f }, { silencioso: true });
      if (S.vista !== 'bandeja') return;
      $('#lb').innerHTML = S.bandeja.length ? S.bandeja.map(s => tarjetaSolicitud(s, true)).join('') : '<div class="vacio">No hay solicitudes en esta vista. 👍</div>';
    });
  }
  function pintarKpis() {
    const el = $('#kpis'); if (!el || !S.inicio) return;
    const i = S.inicio;
    el.innerHTML = bannerCalendario() + `<div class="kpis"><div class="kpi"><b>${i.pendientes || 0}</b><span>Solicitudes pendientes</span></div><div class="kpi"><b>${i.urgentes || 0}</b><span>Urgentes por atender</span></div>
      ${esAdmin() ? `<div class="kpi"><b>${i.por_vencer || 0}</b><span>Accesos por vencer (30 días)</span></div><div class="kpi"><b>${i.vencidos || 0}</b><span>Accesos vencidos</span></div>` : ''}</div>`;
  }
  async function atender(id) {
    const s = buscarSolEnVistas(id) || (S.vista === 'preparar' && S.prep ? S.prep.solicitudes : S.bandeja).find(x => x.id === id);
    try { await asegurarCatalogo(); } catch (e) { /* sin catálogo no se ofrece el reemplazo */ }
    const manuales = s.items.filter(i => i.reemplazo_manual).map(i => i.producto_id);
    const conGuia = !!s.guia_avis, hayAjuste = s.items.some(i => (i.ajuste !== null && i.ajuste !== undefined) || i.reemplazo_manual);
    modal(`<h2>${s.estado === 'PENDIENTE' ? 'Atender' : 'Corregir lo entregado en'} ${esc(s.id)}</h2><p class="muted">${esc(s.nombre)} · ${fecha(s.fecha, true)}${s.box ? ' · ' + esc(s.box) : ''}</p>
      ${conGuia ? `<p class="aviso">📄 Esta solicitud se rebajó con la guía AVIS N° <b>${esc(s.guia_avis)}</b>. Si se entregó otra cantidad u otro producto, indíquelo aquí: queda como <b>corrección a mano</b> y prevalece sobre la guía (la guía no se modifica).</p>` : ''}
      <p class="muted pequeno">Indique la cantidad realmente entregada de cada producto (0 si no hay). Si se entregó otro producto en su lugar (por ejemplo, guante de vinilo en vez de látex), use <b>＋ Se entregó otro producto en su lugar</b>.</p>
      ${s.items.map((i, k) => esExtraItem(i) ? (i.estado === 'REEMPLAZO' && manuales.includes(i.reemplaza) && !i.guia ? '' : lineaItemSol(i)) : `<div class="producto" style="box-shadow:none;border:1px solid var(--borde);flex-wrap:wrap"><div class="nom">${esc(i.nombre)}<small>Solicitado: ${txtCant(i.solicitada, i)}${i.segun_guia !== null && i.segun_guia !== undefined ? ' · según guía: ' + txtCant(i.segun_guia, i) : ''}${i.ajuste !== null && i.ajuste !== undefined ? ' · <b>corregido a mano</b>' : ''}${i.factor > 1 ? ' · en UD (unidades AVIS)' : ''}</small></div>
        <input class="num" style="width:90px;text-align:right" type="number" min="0" step="1" id="ent${k}" value="${i.entregada !== null && s.estado !== 'PENDIENTE' ? i.entregada : i.solicitada}">
        <div style="flex-basis:100%;margin-top:6px">
          <button class="btn sec chico" id="rmb${k}" style="${i.reemplazo_manual ? 'display:none' : ''}" onclick="App.mostrarRM(${k}, true)">＋ Se entregó otro producto en su lugar</button>
          <div id="rmf${k}" style="${i.reemplazo_manual ? '' : 'display:none'}"><div class="pequeno muted" style="margin-bottom:4px">Entregado <b>en lugar de</b> ${esc(i.nombre)} (arriba, lo que sí se entregó de lo pedido):</div>
            <div class="fila"><input class="col" id="rp${k}" list="dlCatA" placeholder="Escriba y elija el producto" value="${i.reemplazo_manual ? esc(i.reemplazo_manual.nombre) : ''}" style="padding:6px 8px;font-size:14px">
            <input id="rc${k}" type="number" min="1" step="1" style="width:80px;text-align:right" placeholder="Cant." value="${i.reemplazo_manual ? i.reemplazo_manual.cantidad : ''}"><button class="btn peligro chico" title="Quitar" onclick="App.mostrarRM(${k}, false)">✕</button></div></div>
        </div></div>`).join('')}
      <datalist id="dlCatA">${(S.catalogo || []).map(p => `<option value="${esc(p.nombre)}">`).join('')}</datalist>
      <label>Observación para quien solicitó (opcional)</label><input type="text" id="aobs" maxlength="500" placeholder="Ej: no queda stock de vinilo M">
      ${conGuia && hayAjuste ? `<p><button class="btn sec bloque" onclick="App.quitarAjustes('${s.id}')">↩ Volver a lo que dice la guía (quitar correcciones)</button></p>` : ''}
      <div class="fila"><button class="btn ok col" onclick="App.confirmarAtencion('${s.id}')">${s.estado === 'PENDIENTE' ? 'Registrar entrega' : 'Guardar corrección'}</button><button class="btn peligro col" onclick="App.rechazar('${s.id}')">Nada entregado</button></div>
      <p><button class="btn sec bloque" onclick="App.cerrarModal()">Cancelar</button></p>`);
  }
  function mostrarRM(k, v) { $('#rmf' + k).style.display = v ? '' : 'none'; $('#rmb' + k).style.display = v ? 'none' : ''; if (!v) { $('#rp' + k).value = ''; $('#rc' + k).value = ''; } else $('#rp' + k).focus(); }
  async function quitarAjustes(id) {
    await intentar(async () => { const r = await api('atenderSolicitud', { id, quitar_ajustes: true, items: [] }); cerrarModal(); toast('Solicitud ' + id + ': vuelve a lo que dice la guía (' + r.estado + ').'); S.inicio = null; cargarInicio(); const f = VISTAS[S.vista]; if (f) f(); });
  }
  async function confirmarAtencion(id, rechazo) {
    const s = buscarSolEnVistas(id) || (S.vista === 'preparar' && S.prep ? S.prep.solicitudes : S.bandeja).find(x => x.id === id);
    const items = [];
    for (let k = 0; k < s.items.length; k++) {
      const i = s.items[k]; if (esExtraItem(i)) continue;
      let reemplazo = null;
      const f = $('#rmf' + k), n = $('#rp' + k) ? $('#rp' + k).value.trim() : '';
      if (!rechazo && f && f.style.display !== 'none' && n) {
        const p = prodPorNombre(n), c = Math.round(Number($('#rc' + k).value) || 0);
        if (!p) return toast('Elija de la lista el producto entregado en lugar de ' + i.nombre + '.', true);
        if (!(c > 0)) return toast('Indique la cantidad entregada de ' + p.nombre + '.', true);
        reemplazo = { producto_id: p.id, cantidad: c };
      }
      items.push({ producto_id: i.producto_id, entregada: rechazo ? 0 : ($('#ent' + k).value || 0), reemplazo });
    }
    await intentar(async () => {
      const r = await api('atenderSolicitud', { id, items, obs: $('#aobs').value });
      cerrarModal(); toast('Solicitud ' + id + ': ' + r.estado); S.inicio = null; cargarInicio(); S.vista === 'preparar' ? vPreparar() : vBandeja();
    });
  }
  async function eliminarSolicitud(id) {
    if (!confirm('¿Eliminar definitivamente la solicitud ' + id + '? Se borra también de los reportes y consolidados.')) return;
    await intentar(async () => { await api('eliminarSolicitudes', { ids: [id], confirmacion: 'BORRAR' }); toast('Solicitud eliminada.'); S.inicio = null; cargarInicio(); vBandeja(); });
  }

  /* ---- Editar una solicitud (bodega y administrador), en cualquier estado salvo anulada ---- */
  async function asegurarCatalogo() {
    if (!S.catalogo || !S.catalogo.length) { S.catalogo = await api('catalogo', {}, { silencioso: true }); S.catTs = Date.now(); LS.set('catalogo', S.catalogo); }
    if (!S.inicio) await cargarInicio();
  }
  function buscarSolEnVistas(id) {
    const listas = [S.bandeja, S.prep && S.prep.solicitudes, S.misSol];
    for (const l of listas) { const s = (l || []).find(x => x.id === id); if (s) return s; }
    return null;
  }
  async function editarSolicitudForm(id) {
    const s = buscarSolEnVistas(id); if (!s) return;
    await intentar(async () => {
      await asegurarCatalogo();
      const reemp = s.items.filter(i => i.estado === 'REEMPLAZO');
      S.ed = { id, guia: s.guia_avis || '', items: s.items.filter(i => !esExtraItem(i)).map(i => ({ producto_id: i.producto_id, nombre: i.nombre, cantidad: i.solicitada, entregada: i.entregada, factor: i.factor, unidad_pack: i.unidad_pack,
        sin_cambio: !!i.sin_cambio, nota: i.nota || '',
        cambios: reemp.filter(r => r.reemplaza === i.producto_id).map(r => ({ producto_id: r.producto_id, nombre: r.nombre, entregada: r.entregada, nota: r.nota })) })),
        extras: s.items.filter(i => i.estado === 'EXTRA').map(i => ({ producto_id: i.producto_id, nombre: i.nombre, entregada: i.entregada })) };
      const I = S.inicio || {}, opt = (l, v) => (l || []).map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
      const boxes = (I.boxes || []).includes(s.box) || !s.box ? I.boxes : [s.box].concat(I.boxes || []);
      modal(`<h2>Editar ${esc(s.id)}</h2><p class="muted">${esc(s.nombre)} · ${fecha(s.fecha, true)} · <span class="estado ${COLOR_EST[s.estado] || 'e-gris'}">${esc(s.estado)}</span>${s.guia_avis ? ' · guía AVIS ' + esc(s.guia_avis) : ''}</p>
        <div class="fila"><div class="col"><label>Lugar de entrega</label><select id="edBox">${opt(boxes, s.box)}</select></div>
          <div class="col"><label>Prioridad</label><select id="edPri"><option value="NORMAL">Normal</option><option value="URGENTE" ${s.prioridad === 'URGENTE' ? 'selected' : ''}>Urgente</option></select></div></div>
        <div class="fila"><div class="col"><label>Turno</label><select id="edTur"><option value="">—</option>${opt(I.turnos, s.turno)}</select></div>
          <div class="col"><label>Programa</label><select id="edPro"><option value="">—</option>${opt(I.programas, s.programa)}<option ${s.programa === 'General' ? 'selected' : ''} value="General">Otro / general</option></select></div></div>
        <label>Comentario</label><input type="text" id="edCom" maxlength="500" value="${esc(s.comentario || '')}">
        ${s.guia_avis ? `<div class="aviso">📄 Rebajada con la guía AVIS N° <b>${esc(s.guia_avis)}</b>. Aquí se corrige lo <b>pedido</b>; para corregir lo <b>despachado</b> o a qué solicitud corresponde la guía, use <button class="btn sec chico" onclick="App.abrirGuiaSalida('${esc(String(s.guia_avis).split(',')[0].trim())}')">Editar la guía</button></div>` : ''}
        <h3>Productos pedidos (cantidad en unidades AVIS)</h3><div id="edItems"></div>
        <label>Agregar producto</label><div class="fila"><input class="col" id="edNuevo" list="dlCat" placeholder="Escriba y elija el producto"><input id="edNuevoC" type="number" min="1" step="1" style="width:90px" placeholder="Cant."><button class="btn sec" onclick="App.edAgregar()">＋</button></div>
        <datalist id="dlCat">${S.catalogo.map(p => `<option value="${esc(p.nombre)}">`).join('')}</datalist>
        ${s.guia_avis ? '<p class="muted pequeno">Tiene guía AVIS: al guardar, lo entregado se recalcula con la guía.</p>' : (s.estado !== 'PENDIENTE' ? '<p class="muted pequeno">Lo ya registrado como entregado se conserva; un producto nuevo queda por entregar.</p>' : '')}
        <div class="fila" style="margin-top:12px"><button class="btn ok col" onclick="App.guardarEdicionSol()">Guardar cambios</button><button class="btn sec col" onclick="App.cerrarModal()">Cancelar</button></div>`);
      pintarEdItems();
    });
  }
  function pintarEdItems() {
    const el = $('#edItems'); if (!el) return;
    el.innerHTML = (S.ed.items.length ? S.ed.items.map((i, k) => `<div class="producto" style="box-shadow:none;border:1px solid var(--borde);flex-wrap:wrap"><div class="nom" style="min-width:60%">
        <input list="dlCat" value="${esc(i.nombre)}" title="Escriba otro nombre para cambiar el producto" onchange="App.edCambiarProd(${k}, this.value)" style="padding:6px 8px;font-size:14px">
        ${i.entregada !== null && i.entregada !== undefined ? `<small>Entregado: ${txtCant(i.entregada, i)}</small>` : ''}</div>
      <input class="num" style="width:84px;text-align:right" type="number" min="1" step="1" value="${i.cantidad}" onchange="App.edCant(${k}, this.value)"><button class="btn peligro chico" title="Quitar" onclick="App.edQuitar(${k})">✕</button>
      ${i.sin_cambio ? `<div class="aviso ok" style="flex-basis:100%;margin:6px 0 0">✔ Marcado <b>no hubo cambio</b>: lo que la guía registró con otro nombre se cuenta como ${esc(i.nombre)}. <button class="btn sec chico" onclick="App.edSinCambio(${k}, false)">Deshacer</button></div>` : ''}
      ${i.sin_cambio ? '' : (i.cambios || []).map(c => `<div class="aviso cambio" style="flex-basis:100%;margin:6px 0 0">🔄 En la guía llegó en su lugar <b>${esc(c.nombre)}</b> (${txtCant(c.entregada, i)}).<div class="fila" style="margin-top:6px;flex-wrap:wrap;gap:6px">
        <button class="btn sec chico" onclick="App.edSinCambio(${k}, true)">No hubo cambio: se entregó ${esc(i.nombre)}</button>
        <button class="btn sec chico" onclick="App.edAceptarCambio(${k}, '${c.producto_id}')">Lo pedido era ${esc(c.nombre)}</button></div></div>`).join('')}</div>`).join('')
      : '<p class="aviso falta">Sin productos: agregue al menos uno.</p>') +
      (S.ed.extras && S.ed.extras.length ? `<p class="muted pequeno">Llegaron además sin estar pedidos: ${S.ed.extras.map(e => esc(e.nombre) + ' (' + e.entregada + ')').join(', ')}. Para que cuenten como pedidos, agréguelos abajo.</p>` : '');
  }
  function prodPorNombre(n) { n = String(n || '').trim(); return S.catalogo.find(x => x.nombre === n) || S.catalogo.find(x => normal(x.nombre) === normal(n)) || null; }
  function edCambiarProd(k, v) {
    const p = prodPorNombre(v), it = S.ed.items[k];
    if (!p) { toast('Elija el producto de la lista (escriba parte del nombre y tóquelo).', true); return setTimeout(pintarEdItems, 0); }
    if (S.ed.items.some((x, j) => j !== k && x.producto_id === p.id)) { toast('Ese producto ya está en la solicitud: corrija su cantidad.', true); return setTimeout(pintarEdItems, 0); }
    Object.assign(it, { producto_id: p.id, nombre: p.nombre, factor: p.factor, unidad_pack: p.unidad_pack, entregada: null, cambios: [], sin_cambio: false });
    setTimeout(pintarEdItems, 0);
  }
  function edSinCambio(k, v) { S.ed.items[k].sin_cambio = v; pintarEdItems(); toast(v ? 'Marcado sin cambio. Presione Guardar cambios para aplicarlo.' : 'Se vuelve a mostrar el cambio. Presione Guardar cambios.'); }
  function edAceptarCambio(k, pid) {
    const p = prodPorNombre((S.ed.items[k].cambios.find(c => c.producto_id === pid) || {}).nombre) || { id: pid, nombre: S.ed.items[k].cambios.find(c => c.producto_id === pid).nombre };
    if (S.ed.items.some((x, j) => j !== k && x.producto_id === p.id)) return toast('Ese producto ya está en la solicitud: quite esta línea y corrija la cantidad del otro.', true);
    Object.assign(S.ed.items[k], { producto_id: p.id, nombre: p.nombre, factor: p.factor || 1, unidad_pack: p.unidad_pack || '', entregada: null, cambios: [], sin_cambio: false });
    pintarEdItems(); toast('Listo. Presione Guardar cambios para aplicarlo.');
  }
  function edCant(k, v) { S.ed.items[k].cantidad = Math.max(0, Math.round(Number(v) || 0)); }
  function edQuitar(k) { S.ed.items.splice(k, 1); pintarEdItems(); }
  function edAgregar() {
    const n = $('#edNuevo').value.trim(), c = Math.round(Number($('#edNuevoC').value) || 0);
    const p = prodPorNombre(n);
    if (!p) { toast('Elija el producto de la lista (escriba parte del nombre y tóquelo).', true); return false; }
    if (!(c > 0)) { toast('Indique la cantidad del producto que va a agregar.', true); return false; }
    const ya = S.ed.items.find(i => i.producto_id === p.id);
    if (ya) ya.cantidad += c; else S.ed.items.push({ producto_id: p.id, nombre: p.nombre, cantidad: c, entregada: null, factor: p.factor, unidad_pack: p.unidad_pack });
    $('#edNuevo').value = ''; $('#edNuevoC').value = ''; pintarEdItems(); return true;
  }
  async function guardarEdicionSol() {
    // si quedó un producto escrito en «Agregar producto» sin presionar ＋, se agrega antes de guardar
    if ($('#edNuevo') && $('#edNuevo').value.trim() && !edAgregar()) return;
    const d = { id: S.ed.id, box: $('#edBox').value, turno: $('#edTur').value, programa: $('#edPro').value, prioridad: $('#edPri').value, comentario: $('#edCom').value,
      items: S.ed.items.filter(i => i.cantidad > 0).map(i => ({ producto_id: i.producto_id, cantidad: i.cantidad, sin_cambio: !!i.sin_cambio })) };
    await intentar(async () => {
      const r = await api('editarSolicitud', d);
      cerrarModal(); toast('Solicitud ' + r.id + ' actualizada (' + r.estado.toLowerCase() + ').'); S.inicio = null; cargarInicio();
      const f = VISTAS[S.vista]; if (f) f();
    });
  }

  /* ================= Preparación semanal de entregas (bodega) ================= */
  const isoD = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const lunesDe = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const masDias = (iso, n) => { const x = new Date(iso + 'T12:00:00'); x.setDate(x.getDate() + n); return isoD(x); };
  const SEPARAR = [['BTP', 'Box, turno y programa'], ['B', 'Box'], ['T', 'Turno'], ['P', 'Programa']];
  function semana(n) { S.filtro.prepLunes = n === 0 ? isoD(lunesDe(new Date())) : masDias(S.filtro.prepLunes, 7 * n); S.prepNoSel = {}; vPreparar(); }
  function irSemana(v) { if (!v) return; S.filtro.prepLunes = isoD(lunesDe(new Date(v + 'T12:00:00'))); S.prepNoSel = {}; vPreparar(); }
  // grupos marcados para imprimir o descargar (por defecto, todos)
  const prepMarcados = () => (S.prepGrupos || []).filter(g => !(S.prepNoSel || {})[g.titulo]);
  function marcarGrupo(k, v) { S.prepNoSel = S.prepNoSel || {}; const t = S.prepGrupos[k].titulo; if (v) delete S.prepNoSel[t]; else S.prepNoSel[t] = 1; contarMarcados(); }
  function marcarTodos(v) { S.prepNoSel = {}; if (!v) (S.prepGrupos || []).forEach(g => S.prepNoSel[g.titulo] = 1); document.querySelectorAll('.prSel').forEach(c => c.checked = v); contarMarcados(); }
  function contarMarcados() {
    const n = prepMarcados().length, t = (S.prepGrupos || []).length;
    const a = $('#prCuenta'); if (a) a.textContent = n + ' de ' + t + ' grupo' + (t === 1 ? '' : 's') + ' marcado' + (t === 1 ? '' : 's');
    const b = $('#prBtnImp'); if (b) b.textContent = '🖨 Imprimir marcados (' + n + ')';
    const c = $('#prBtnXls'); if (c) c.textContent = '⬇ Excel de marcados (' + n + ')';
  }
  async function vPreparar() {
    const f = S.filtro;
    if (!f.prepLunes) f.prepLunes = isoD(lunesDe(new Date()));
    f.prepAgrupar = f.prepAgrupar || 'BTP'; f.prepIncluir = f.prepIncluir || 'PENDIENTES';
    const lun = f.prepLunes, dom = masDias(lun, 6), actual = lun === isoD(lunesDe(new Date()));
    cargarPDF().catch(() => {});
    V(`<div class="tarjeta"><p class="muted">Lista de lo que se debe preparar en bodega, separada por box, turno y programa. Al imprimir, cada grupo sale en una hoja distinta.</p>
      <div class="fila" style="align-items:center"><button class="btn sec chico" onclick="App.semana(-1)" title="Semana anterior">◀</button>
        <div class="col" style="text-align:center"><b>Semana del ${fecha(lun)} al ${fecha(dom)}</b> ${actual ? '<span class="estado e-verde">Semana actual</span>' : `<button class="btn sec chico" onclick="App.semana(0)">Ir a la actual</button>`}</div>
        <button class="btn sec chico" onclick="App.semana(1)" title="Semana siguiente">▶</button></div>
      <div class="fila"><div class="col"><label>Otra semana (elija cualquier día)</label><input type="date" value="${lun}" onchange="App.irSemana(this.value)"></div>
        <div class="col"><label>Separar por</label><select onchange="App.filtrar('prepAgrupar', this.value)">${SEPARAR.map(x => `<option value="${x[0]}" ${f.prepAgrupar === x[0] ? 'selected' : ''}>${x[1]}</option>`).join('')}</select></div>
        <div class="col"><label>Incluir</label><select onchange="App.filtrar('prepIncluir', this.value)"><option value="PENDIENTES">Solo pendientes de entrega</option><option value="TODAS" ${f.prepIncluir === 'TODAS' ? 'selected' : ''}>Todas (también las entregadas)</option></select></div></div>
      <div class="fila" style="margin-top:10px"><button class="btn" id="prBtnImp" onclick="App.imprimirPreparacion()">🖨 Imprimir marcados</button><button class="btn sec" id="prBtnXls" onclick="App.excelPreparacion()">⬇ Excel de marcados</button></div>
      <p class="muted pequeno">Se genera un PDF tamaño carta, con letra grande y cada grupo marcado en una hoja distinta. Use las casillas de cada grupo para elegir cuáles imprimir.</p></div>
      <div id="prOut"><div class="vacio"><div class="spinner"></div></div></div>`);
    await intentar(async () => {
      const P = await api('preparacion', { desde: lun, hasta: dom, incluir: f.prepIncluir }, { silencioso: true });
      if (S.vista !== 'preparar' || S.filtro.prepLunes !== lun) return;
      S.prep = P; pintarPreparacion();
    });
  }
  function gruposPrep(P, modo) {
    const ord = (l, v) => { const i = l.indexOf(v); return i < 0 ? 999 : i; }, g = {};
    P.solicitudes.forEach(s => {
      const box = s.box || 'Sin lugar', tur = s.turno || 'Sin turno', pro = s.programa || 'Sin programa';
      const partes = { B: [box], T: [tur], P: [pro] }[modo] || [box, tur, pro], k = partes.join(' · ');
      const x = g[k] = g[k] || { titulo: k, box, tur, pro, sols: [], prods: {} };
      x.sols.push(s);
      s.items.filter(i => !esExtraItem(i)).forEach(i => {
        const p = x.prods[i.producto_id] = x.prods[i.producto_id] || { nombre: i.nombre, factor: i.factor, unidad_pack: i.unidad_pack, solicitada: 0, entregada: 0, hayEnt: false, n: 0 };
        p.solicitada += i.solicitada; p.n++; if (i.entregada !== null) { p.entregada += i.entregada; p.hayEnt = true; }
      });
    });
    const clave = x => ({ B: [ord(P.boxes, x.box)], T: [ord(P.turnos, x.tur)], P: [ord(P.programas, x.pro)] }[modo] || [ord(P.boxes, x.box), ord(P.turnos, x.tur), ord(P.programas, x.pro)]);
    return Object.values(g).sort((a, b) => { const ka = clave(a), kb = clave(b); for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i]; return a.titulo.localeCompare(b.titulo); })
      .map(x => Object.assign(x, { prods: Object.values(x.prods).sort((a, b) => a.nombre.localeCompare(b.nombre)), pend: x.sols.filter(s => s.estado === 'PENDIENTE') }));
  }
  const equiv = p => p.factor > 1 && p.unidad_pack ? Math.round(p.solicitada / p.factor * 100) / 100 + ' ' + p.unidad_pack : '';
  function pintarPreparacion() {
    const P = S.prep, todas = S.filtro.prepIncluir === 'TODAS', G = S.prepGrupos = gruposPrep(P, S.filtro.prepAgrupar);
    const el = $('#prOut'); if (!el) return;
    if (!G.length) { el.innerHTML = `<div class="vacio">${todas ? 'No hay solicitudes en esta semana.' : 'No hay solicitudes pendientes de entrega en esta semana. 👍'}</div>`; return; }
    const ns = S.prepNoSel || {};
    el.innerHTML = `<div class="tarjeta fila" style="align-items:center;flex-wrap:wrap;gap:8px"><span class="col muted"><b id="prCuenta"></b> · ${P.solicitudes.length} solicitudes${todas ? '' : ' pendientes'}</span>
        <button class="btn sec chico" onclick="App.marcarTodos(true)">☑ Marcar todos</button><button class="btn sec chico" onclick="App.marcarTodos(false)">☐ Ninguno</button></div>` + G.map((g, k) => `<div class="tarjeta">
      <div class="fila entre" style="align-items:center"><label class="check" style="margin:0;flex:1"><input type="checkbox" class="prSel" ${ns[g.titulo] ? '' : 'checked'} onchange="App.marcarGrupo(${k}, this.checked)"> <span><h2 style="margin:0;display:inline">${esc(g.titulo)}</h2></span></label><span class="muted">${g.sols.length} solicitud${g.sols.length === 1 ? '' : 'es'}</span></div>
      <p class="muted pequeno">${codigoGrupo(g) ? 'Código para la guía AVIS: <b class="codigo">' + esc(codigoGrupo(g)) + '</b>' : 'El código para la guía AVIS se asigna al imprimir.'}</p>
      <div class="tabla-wrap"><table><thead><tr><th>Producto</th><th class="num">${todas ? 'Solicitado' : 'A preparar'}</th>${todas ? '<th class="num">Entregado</th>' : ''}</tr></thead><tbody>
      ${g.prods.map(p => `<tr><td>${esc(p.nombre)}</td><td class="num"><b>${txtCant(p.solicitada, p)}</b></td>${todas ? `<td class="num">${p.hayEnt ? txtCant(p.entregada, p) : '—'}</td>` : ''}</tr>`).join('')}</tbody></table></div>
      <details><summary class="muted">${g.sols.length === 1 ? 'Ver la solicitud del grupo' : 'Ver las ' + g.sols.length + ' solicitudes del grupo'}</summary>
        ${g.sols.map(s => `<div class="item-sol"><span><b>${esc(s.id)}</b> · ${fecha(s.fecha, true)} · ${esc(s.nombre)}${S.filtro.prepAgrupar === 'BTP' ? '' : ' · ' + esc([s.box, s.turno, s.programa].filter(Boolean).join(' · '))}${s.prioridad === 'URGENTE' ? ' <span class="estado e-rojo">URGENTE</span>' : ''}${s.comentario ? '<br><span class="muted">“' + esc(s.comentario) + '”</span>' : ''}</span>
          <span>${s.estado === 'PENDIENTE' ? `<button class="btn sec chico" onclick="App.atender('${s.id}')">Entrega parcial…</button>` : `<span class="estado ${COLOR_EST[s.estado] || 'e-gris'}">${esc(s.estado)}</span>`} <button class="btn sec chico" onclick="App.editarSolicitudForm('${s.id}')">✏</button></span></div>`).join('')}</details>
      ${g.pend.length ? `<p><button class="btn ok bloque" onclick="App.entregarGrupoForm(${k})">✓ Entregado: ${g.pend.length === 1 ? 'marcar la solicitud pendiente como entregada' : 'marcar las ' + g.pend.length + ' solicitudes pendientes como entregadas'}</button></p>` : '<p><span class="estado e-verde">Todo entregado</span></p>'}</div>`).join('');
    contarMarcados();
  }
  function entregarGrupoForm(k) {
    const g = S.prepGrupos[k];
    modal(`<h2>Marcar como entregado</h2><p><b>${esc(g.titulo)}</b></p>
      <p>Se registrará como entregado <b>todo lo solicitado</b> en ${g.pend.length === 1 ? 'la solicitud pendiente' : 'las ' + g.pend.length + ' solicitudes pendientes'} de este grupo: ${g.pend.map(s => esc(s.id)).join(', ')}.</p>
      <p class="muted pequeno">Si algún producto no se entregó completo, use <b>Entrega parcial…</b> en esa solicitud antes de marcar el grupo.</p>
      <label>Observación (opcional)</label><input type="text" id="egObs" maxlength="500">
      <div class="fila" style="margin-top:12px"><button class="btn ok col" onclick="App.entregarGrupo(${k})">Confirmar entrega</button><button class="btn sec col" onclick="App.cerrarModal()">Cancelar</button></div>`);
  }
  async function entregarGrupo(k) {
    const g = S.prepGrupos[k];
    await intentar(async () => {
      const r = await api('entregarLote', { ids: g.pend.map(s => s.id), obs: $('#egObs').value });
      cerrarModal(); toast(r.entregadas + ' solicitud' + (r.entregadas === 1 ? '' : 'es') + ' marcada' + (r.entregadas === 1 ? '' : 's') + ' como entregada' + (r.entregadas === 1 ? '' : 's') + '.' + (r.omitidas && r.omitidas.length ? ' Omitidas: ' + r.omitidas.join(', ') : ''));
      S.inicio = null; cargarInicio(); vPreparar();
    });
  }
  // Código PD-xxxxx del grupo: se escribe en la observación de la guía en AVIS para emparejarla con estas solicitudes
  function codigoGrupo(g) { const c = g.sols.length && g.sols[0].codigo_despacho; return c && g.sols.every(s => s.codigo_despacho === c) ? c : ''; }
  const unicos = l => l.filter((v, i) => v && l.indexOf(v) === i);
  function datosGrupo(g) {
    const box = unicos(g.sols.map(s => s.box)), tur = unicos(g.sols.map(s => s.turno)), pro = unicos(g.sols.map(s => s.programa));
    const v = l => l.length === 1 ? l[0] : (l.length ? 'varios' : '—');
    return { box: v(box), turno: v(tur), programa: v(pro), obs: [g.codigo || codigoGrupo(g)].concat(box.length === 1 ? box : []).concat(tur.length === 1 ? tur : []).concat(pro.length === 1 ? pro : []).filter(Boolean).join(' ') };
  }
  async function asegurarCodigos(G) {
    const r = await api('codigosPreparacion', { grupos: G.map(g => { const d = datosGrupo(g); return { ids: g.sols.map(s => s.id), box: d.box, turno: d.turno, programa: d.programa }; }) }, { silencioso: true });
    G.forEach((g, k) => { g.codigo = r[k].codigo; g.sols.forEach(s => { s.codigo_despacho = r[k].codigo; }); });
  }
  // PDF tamaño carta (612 × 792 pt), letra grande, una hoja por grupo marcado. Igual en celular y computador.
  async function imprimirPreparacion() {
    const G = prepMarcados(), P = S.prep;
    if (!S.prepGrupos || !S.prepGrupos.length) return toast('No hay solicitudes para imprimir en esta semana.', true);
    if (!G.length) return toast('Marque al menos un grupo para imprimir.', true);
    const listo = window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API.autoTable;
    const ventana = listo && !matchMedia('(pointer:coarse)').matches ? window.open('', '_blank') : null;
    await intentar(async () => {
      await Promise.all([cargarPDF(), asegurarCodigos(G)]);
      const doc = pdfPreparacion(G, P), nombre = 'Pedidos_Dental_Semana_' + fecha(P.desde).slice(0, 5).replace('/', '-') + '_al_' + fecha(P.hasta).slice(0, 5).replace('/', '-') + '_Carta.pdf';
      // en computador se abre el PDF listo para imprimir; en celular (o si el navegador bloquea la ventana) se descarga
      let abierto = false;
      if (ventana) { try { doc.autoPrint(); ventana.location.href = doc.output('bloburl'); abierto = true; } catch (e) { abierto = false; } }
      if (!abierto) { if (ventana) try { ventana.close(); } catch (e) {} doc.save(nombre); toast('PDF descargado: ' + nombre); }
      pintarPreparacion();
    });
  }
  function pdfPreparacion(G, P) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait' });
    const M = 34, W = 612, H = 792, AZUL = [31, 78, 121], TIT = [36, 89, 145], GRIS = [90, 90, 90];
    const todas = S.filtro.prepIncluir === 'TODAS', btp = S.filtro.prepAgrupar === 'BTP', a = new Date();
    const dos = n => String(n).padStart(2, '0');
    const impreso = dos(a.getDate()) + '/' + dos(a.getMonth() + 1) + '/' + a.getFullYear() + ' ' + dos(a.getHours()) + ':' + dos(a.getMinutes());
    const limpio = t => String(t == null ? '' : t).replace(/[→⟶]/g, '>').replace(/[^\x00-\xFF‘’“”–—…•]/g, '');
    const cabecera = () => {
      doc.setTextColor(0); doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.text(limpio(P.unidad), M, M + 12);
      doc.setFont('helvetica', 'normal'); doc.text('Preparación de entregas · Bodega dental', M, M + 27);
      doc.text('Semana del ' + fecha(P.desde) + ' al ' + fecha(P.hasta), W - M, M + 12, { align: 'right' });
      doc.text('Impreso ' + impreso, W - M, M + 27, { align: 'right' });
      doc.setDrawColor(...AZUL); doc.setLineWidth(1.5); doc.line(M, M + 36, W - M, M + 36);
    };
    G.forEach((g, gi) => {
      if (gi) doc.addPage();
      cabecera();
      const dg = datosGrupo(g), cod = g.codigo || codigoGrupo(g), anchoCod = 150;
      // recuadro del código para la guía AVIS
      if (cod) {
        const x0 = W - M - anchoCod, y0 = M + 46;
        doc.setDrawColor(...AZUL); doc.setLineWidth(1.6); doc.setFillColor(232, 240, 248); doc.roundedRect(x0, y0, anchoCod, 52, 5, 5, 'FD');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...AZUL); doc.text('CÓDIGO PARA LA GUÍA AVIS', x0 + anchoCod / 2, y0 + 15, { align: 'center' });
        doc.setFontSize(22); doc.setTextColor(0); doc.text(cod, x0 + anchoCod / 2, y0 + 40, { align: 'center' });
      }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.setTextColor(...TIT);
      const tit = doc.splitTextToSize(limpio(g.titulo), W - 2 * M - anchoCod - 14); doc.text(tit, M, M + 66);
      let y = M + 66 + (tit.length - 1) * 25;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(12.5); doc.setTextColor(0);
      const lin = doc.splitTextToSize(limpio((/^box\b/i.test(dg.box) ? dg.box : 'Lugar: ' + dg.box) + '   ·   Turno: ' + dg.turno + '   ·   Programa: ' + dg.programa), W - 2 * M - anchoCod - 14);
      doc.text(lin, M, y + 22); y += 22 + (lin.length - 1) * 15;
      doc.setFontSize(11); doc.setTextColor(...GRIS);
      doc.text(g.sols.length + ' solicitud' + (g.sols.length === 1 ? '' : 'es') + ' · ' + g.prods.length + ' producto' + (g.prods.length === 1 ? '' : 's') + (todas ? '' : ' · pendientes de entrega'), M, y + 17);
      y = Math.max(y + 17, M + 98);
      if (cod) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...AZUL);
        const obs = doc.splitTextToSize(limpio('En AVIS, escriba en la observación de la guía de despacho: ' + dg.obs), W - 2 * M); doc.text(obs, M, y + 18); y += 18 + (obs.length - 1) * 13;
      }
      const LOTE_H = 17;
      doc.autoTable({
        startY: y + 12, margin: { left: M, right: M, top: M + 50, bottom: M + 20 },
        head: [['N°', 'Producto (nombre en AVIS)', 'Cantidad solicitada', 'Cantidad preparada', 'N° de lote (hasta 3)']],
        body: g.prods.map((p, i) => [i + 1, limpio(p.nombre), p.solicitada + ' UD' + (equiv(p) ? '\n(' + limpio(equiv(p)) + ')' : ''), '', '']),
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: 11, textColor: 20, cellPadding: { top: 5, bottom: 5, left: 5, right: 5 }, lineColor: [150, 150, 150], lineWidth: 0.6, valign: 'middle', minCellHeight: LOTE_H * 3 + 6 },
        headStyles: { fillColor: [230, 237, 245], textColor: 20, fontStyle: 'bold', fontSize: 10, valign: 'middle', minCellHeight: 20 },
        columnStyles: { 0: { cellWidth: 24, halign: 'center' }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 76, halign: 'right', fontStyle: 'bold' }, 3: { cellWidth: 76 }, 4: { cellWidth: 150 } },
        didDrawCell: d => {
          if (d.section !== 'body' || d.column.index !== 4) return;
          doc.setDrawColor(120); doc.setLineWidth(0.5); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(120);
          for (let k = 0; k < 3; k++) { const yy = d.cell.y + 4 + LOTE_H * (k + 1); doc.text(String(k + 1), d.cell.x + 5, yy - 3); doc.line(d.cell.x + 14, yy, d.cell.x + d.cell.width - 6, yy); }
        },
        didDrawPage: d => { if (d.pageNumber > 1) cabecera(); }
      });
      y = doc.lastAutoTable.finalY + 26;
      // «Solicitudes incluidas» y las firmas van juntas: si no caben en lo que queda de la hoja, pasan a la siguiente
      const alto = 20 + (g.sols.length + 1) * 21 + g.sols.filter(x => (x.comentario || '').length > 45).length * 12 + 100;
      if (y + alto > H - M - 20) { doc.addPage(); cabecera(); y = M + 66; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...TIT); doc.text('Solicitudes incluidas', M + 4, y);
      doc.autoTable({
        startY: y + 8, margin: { left: M, right: M, top: M + 50, bottom: M + 20 },
        head: [['Solicitud', 'Fecha', 'Solicitado por'].concat(btp ? [] : ['Box · turno · programa']).concat(['Prioridad', 'Comentario'])],
        body: g.sols.map(s => [s.id, fecha(s.fecha, true), limpio(s.nombre)].concat(btp ? [] : [limpio([s.box, s.turno, s.programa].filter(Boolean).join(' · '))]).concat([s.prioridad === 'URGENTE' ? 'URGENTE' : 'Normal', limpio(s.comentario || '')])),
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: 10, textColor: 20, cellPadding: 5, lineColor: [150, 150, 150], lineWidth: 0.6, valign: 'middle' },
        headStyles: { fillColor: [230, 237, 245], textColor: 20, fontStyle: 'bold', fontSize: 10 },
        columnStyles: { 0: { cellWidth: 70 }, 1: { cellWidth: 98 }, 2: { cellWidth: btp ? 105 : 90 } },
        didParseCell: d => { if (d.section === 'body' && d.cell.raw === 'URGENTE') { d.cell.styles.textColor = [192, 57, 43]; d.cell.styles.fontStyle = 'bold'; } },
        didDrawPage: d => { if (d.pageNumber > 1) cabecera(); }
      });
      y = doc.lastAutoTable.finalY + 52;
      if (y > H - M - 50) { y = Math.max(doc.lastAutoTable.finalY + 30, H - M - 50); }
      const ancho = (W - 2 * M - 2 * 22) / 3;
      ['Preparado por', 'Recibido por', 'Fecha y hora de entrega'].forEach((t, k) => {
        const x = M + k * (ancho + 22); doc.setDrawColor(0); doc.setLineWidth(0.8); doc.line(x, y, x + ancho, y);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(0); doc.text(t, x + ancho / 2, y + 14, { align: 'center' });
      });
      doc.setFontSize(10); doc.setTextColor(...GRIS);
      doc.text(doc.splitTextToSize(limpio('Al registrar el despacho en AVIS, escriba el código ' + (cod || '') + ' en la observación de la guía: al cargar la guía en la app, se rebaja directamente en estas solicitudes.'), W - 2 * M - 8), M + 4, y + 40);
    });
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(140); doc.text('Página ' + i + ' de ' + n, W - M, H - 16, { align: 'right' }); }
    return doc;
  }
  async function excelPreparacion() {
    const G = prepMarcados(), P = S.prep;
    if (!S.prepGrupos || !S.prepGrupos.length) return toast('No hay solicitudes en esta semana.', true);
    if (!G.length) return toast('Marque al menos un grupo para descargar.', true);
    await intentar(async () => {
      await Promise.all([cargarXLSX(), asegurarCodigos(G)]);
      const wb = XLSX.utils.book_new(), usados = {}, btp = S.filtro.prepAgrupar === 'BTP';
      G.forEach(g => {
        const dg = datosGrupo(g);
        const filas = [[P.unidad + ' · Preparación de entregas'], ['Semana del ' + fecha(P.desde) + ' al ' + fecha(P.hasta)], [g.titulo],
          ['Box', dg.box, 'Turno', dg.turno, 'Programa', dg.programa], ['Código para la guía AVIS', g.codigo, 'Observación sugerida en AVIS', dg.obs], [],
          ['N°', 'Producto (nombre en AVIS)', 'Cantidad solicitada (UD)', 'Equivale a', 'Cantidad preparada', 'Lote 1', 'Lote 2', 'Lote 3']]
          .concat(g.prods.map((p, i) => [i + 1, p.nombre, p.solicitada, equiv(p), '', '', '', '']))
          .concat([[], ['Solicitudes incluidas'], ['Solicitud', 'Fecha', 'Solicitado por'].concat(btp ? [] : ['Box · turno · programa']).concat(['Prioridad', 'Estado', 'Comentario'])])
          .concat(g.sols.map(s => [s.id, fecha(s.fecha, true), s.nombre].concat(btp ? [] : [[s.box, s.turno, s.programa].filter(Boolean).join(' · ')]).concat([s.prioridad, s.estado, s.comentario || ''])));
        const ws = XLSX.utils.aoa_to_sheet(filas);
        ws['!cols'] = [{ wch: 22 }, { wch: 52 }, { wch: 16 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];
        let n = (g.codigo ? g.codigo + ' ' : '') + g.titulo.replace(/[\[\]:*?\/\\]/g, '').replace(/Box /g, 'B'), b; n = n.slice(0, 28); b = n; let c = 2;
        while (usados[n]) n = b.slice(0, 26) + ' ' + c++;
        usados[n] = 1; XLSX.utils.book_append_sheet(wb, ws, n);
      });
      XLSX.writeFile(wb, 'Preparacion_bodega_' + P.desde + '_al_' + P.hasta + '.xlsx');
      pintarPreparacion();
    });
  }

  /* ================= Guías de despacho AVIS (rebaja de solicitudes) ================= */
  async function cargarPdfJs() {
    if (window.pdfjsLib) return;
    let base = 'lib/';
    try { await cargarScript('lib/pdf.min.js'); }
    catch (e) {
      base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
      try { await cargarScript(base + 'pdf.min.js'); } catch (e2) { throw new Error('No se pudo cargar el lector de PDF. Verifique que la carpeta lib esté subida a GitHub y recargue la app.'); }
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
  }
  async function leerGuiaPdf(file) {
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise, pags = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const pg = await doc.getPage(n), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
      pags.push({ items: tc.items.map(i => ({ s: i.str, x: i.transform[4], y: vp.height - i.transform[5], w: i.width })) });
    }
    const g = parsearGuiaAvis(pags); g.archivo = file.name;
    if (!g.salida || !g.items.length) throw new Error('no parece una guía "Despacho Unidades Internas" de AVIS');
    return g;
  }
  async function vGuias() {
    const tab = S.filtro.guiasTab || 'CARGAR';
    const tabs = [['CARGAR', '📄 Cargar guías'], ['CARGADAS', '🗂 Guías cargadas'], ['FALTANTES', '🚫 No despachado']];
    V(`<div class="chips" style="margin-bottom:10px">${tabs.map(t => `<button class="chip ${tab === t[0] ? 'activo' : ''}" onclick="App.filtrar('guiasTab','${t[0]}')">${t[1]}</button>`).join('')}</div><div id="gv"></div>`);
    if (tab === 'CARGADAS') return pintarGuiasCargadas();
    if (tab === 'FALTANTES') return pintarFaltantesTab();
    cargarPdfJs().catch(() => {});
    $('#gv').innerHTML = `<div class="tarjeta"><h2>Rebajar solicitudes con la guía de AVIS</h2>
      <p class="muted">Suba las guías <b>Despacho Unidades Internas</b> que AVIS genera al despachar a los sillones (PDF). Puede elegir varias a la vez. La app reconoce el box, los productos y las cantidades, propone a qué solicitudes corresponde cada guía y muestra qué se entregó completo, qué faltó y qué producto se cambió (por ejemplo, otro material o talla de guante).</p>
      <label>Guías de despacho (PDF)</label><input type="file" id="gFiles" accept="application/pdf,.pdf" multiple onchange="App.leerGuias(this.files)">
      <p class="muted pequeno">Nada se modifica hasta que presione <b>Confirmar y rebajar</b> en cada guía. Para que la app proponga mejor la solicitud, conviene escribir en la observación de AVIS el box, el turno y el programa (ej.: “Box 12 vespertino morbilidad”).</p></div>
      <div id="gLista">${S.guias && S.guias.length ? '' : ''}</div>`;
    if (S.guias && S.guias.length) pintarGuias();
  }
  async function leerGuias(files) {
    files = Array.from(files || []); if (!files.length) return;
    $('#gLista').innerHTML = '<div class="vacio"><div class="spinner"></div><p>Leyendo ' + files.length + ' guía(s)…</p></div>';
    await intentar(async () => {
      await cargarPdfJs();
      const leidas = [], errores = [];
      for (const f of files) { try { leidas.push(await leerGuiaPdf(f)); } catch (e) { errores.push({ archivo: f.name, error: 'No se pudo leer: ' + e.message }); } }
      S.guias = []; S.guiasErr = errores;
      if (leidas.length) {
        const rev = await api('revisarGuias', { guias: leidas });
        S.guias = rev.map((r, k) => Object.assign(r, { original: leidas[k], estadoCarga: r.error ? 'ERROR' : (r.duplicada ? 'DUPLICADA' : 'REVISAR') }));
      }
      pintarGuias();
    });
    const inp = $('#gFiles'); if (inp) inp.value = '';
  }
  const ICONO_EST = { ENTREGADO: ['✅', 'Completo'], PARCIAL: ['🟡', 'Parcial'], 'NO ENTREGADO': ['❌', 'No despachado'], REEMPLAZADO: ['🔄', 'Con cambio'] };
  function htmlSimulacion(sim, aplicada) {
    if (!sim.solicitudes.length) return `<p class="aviso">No hay solicitudes elegidas: la guía se registrará sin rebajar ninguna solicitud.</p>` +
      (sim.sin_solicitud.length ? `<p class="muted pequeno">Productos de la guía: ${sim.sin_solicitud.map(x => esc(x.nombre) + ' (' + num(x.cantidad) + ')').join(', ')}</p>` : '');
    return sim.solicitudes.map(s => {
      if (!s.recibe) return `<div class="sim"><b>${esc(s.id)}</b> <span class="muted">· no recibe productos de esta guía; no se modifica.</span></div>`;
      return `<div class="sim"><div class="fila entre"><span><b>${esc(s.id)}</b> <span class="muted pequeno">${fecha(s.fecha)} · ${esc(s.nombre)} · ${esc([s.turno, s.programa].filter(Boolean).join(' · '))}</span></span>
        <span><span class="estado ${COLOR_EST[s.estado_actual] || 'e-gris'}">${esc(s.estado_actual)}</span> → <span class="estado ${COLOR_EST[s.estado_nuevo] || 'e-gris'}">${esc(s.estado_nuevo)}</span></span></div>
        <div class="tabla-wrap"><table class="tsim"><thead><tr><th></th><th>Producto</th><th class="num">Pedido</th><th class="num">Despachado</th><th class="num">Falta</th></tr></thead><tbody>
        ${s.items.map(i => { const ic = ICONO_EST[i.estado] || ['', i.estado];
          return `<tr class="${i.faltante ? 'falta' : ''}"><td title="${ic[1]}">${ic[0]}</td><td>${esc(i.nombre)}${i.sobre ? ` <span class="estado e-azul">+${num(i.sobre)} sobre lo pedido</span>` : ''}${i.antes !== null && i.antes !== undefined && i.antes !== i.entregada ? ` <span class="muted pequeno">(antes ${num(i.antes)})</span>` : ''}</td>
            <td class="num">${num(i.solicitada)}</td><td class="num">${num(i.entregada)}</td><td class="num">${i.faltante ? '<b>' + num(i.faltante) + '</b>' : ''}</td></tr>` +
            i.reemplazos.map(r => `<tr class="cambio"><td>🔄</td><td colspan="2"><b>${esc(r.cambio)}</b>: se despachó ${esc(r.nombre)}</td><td class="num">${num(r.cantidad)}</td><td></td></tr>`).join(''); }).join('')}
        ${s.extras.map(e => `<tr class="extra"><td>➕</td><td colspan="2">${esc(e.nombre)} <span class="muted pequeno">(no estaba en la solicitud)</span></td><td class="num">${num(e.cantidad)}</td><td></td></tr>`).join('')}
        </tbody></table></div></div>`;
    }).join('') + (sim.cambios.length ? `<div class="aviso cambio"><b>🔄 Cambios de producto (${sim.cambios.length})</b><br>${sim.cambios.map(c => `${esc(c.pedido)} → <b>${esc(c.despachado)}</b> (${num(c.cantidad)}): ${esc(c.cambio.charAt(0).toLowerCase() + c.cambio.slice(1))}`).join('<br>')}</div>` : '')
      + (sim.faltantes.length ? `<div class="aviso falta"><b>❌ No despachado, posiblemente sin stock (${sim.faltantes.length})</b><br>${sim.faltantes.map(f => `${esc(f.nombre)}: faltó ${num(f.cantidad)} (${esc(f.solicitud_id)})`).join('<br>')}<br><span class="pequeno">${aplicada ? 'Quedó' : 'Quedará'} en “No despachado” para considerarlo en el pedido mensual.</span></div>` : '')
      + (sim.no_reconocidos.length ? `<div class="aviso"><b>Productos que no están en el catálogo de la app</b><br>${sim.no_reconocidos.map(x => esc(x.codigo + ' ' + x.descripcion) + ' (' + num(x.cantidad) + ')').join('<br>')}<br><span class="pequeno">No se descuentan de ninguna solicitud.</span></div>` : '');
  }
  function pintarGuias() {
    const el = $('#gLista'); if (!el) return;
    const L = S.guias || [], errs = S.guiasErr || [];
    const pend = L.filter(g => g.estadoCarga === 'REVISAR').length;
    el.innerHTML = errs.map(e => `<div class="tarjeta"><b>${esc(e.archivo)}</b><p class="aviso falta">${esc(e.error)}</p></div>`).join('') +
      (pend > 1 ? `<p><button class="btn ok bloque" onclick="App.aplicarTodasGuias()">✓ Confirmar y rebajar las ${pend} guías revisadas</button></p>` : '') +
      L.map((r, k) => {
        if (r.estadoCarga === 'ERROR') return `<div class="tarjeta"><b>${esc(r.archivo)}</b><p class="aviso falta">${esc(r.error)}</p></div>`;
        const g = r.guia, apl = r.estadoCarga === 'APLICADA';
        const chip = { REVISAR: ['e-amarillo', 'Por confirmar'], DUPLICADA: ['e-gris', 'Ya cargada'], APLICADA: ['e-verde', 'Cargada ✓'] }[r.estadoCarga];
        const cand = r.candidatas.length ? r.candidatas.map(c => `<label class="check-sol"><input type="checkbox" ${r.seleccion.includes(c.id) ? 'checked' : ''} ${r.estadoCarga !== 'REVISAR' ? 'disabled' : ''} onchange="App.elegirSolGuia(${k},'${c.id}',this.checked)">
            <span><b>${esc(c.id)}</b> · ${fecha(c.fecha)} · ${esc(c.nombre)}<br><span class="muted pequeno">${esc([c.box !== g.box ? c.box : '', c.turno, c.programa].filter(Boolean).join(' · '))} · <span class="estado ${COLOR_EST[c.estado] || 'e-gris'}">${esc(c.estado)}</span>${c.guia_avis ? ' · guía ' + esc(c.guia_avis) : ''}${c.codigo ? ' · código ' + esc(c.codigo) : ''} · coincide ${c.coincide} de ${c.n_items} producto(s)${c.familia ? ' + ' + c.familia + ' similar(es)' : ''}${c.por_codigo ? ' · <span class="estado e-verde">por código</span>' : (c.sugerida ? ' · <b>sugerida</b>' : '')}${c.agregada && !c.sugerida ? ' · agregada a mano' : ''}</span></span></label>`).join('')
          : `<p class="muted">No hay solicitudes de ${esc(g.box || 'ese box')} de los últimos 14 días pendientes de despacho.</p>`;
        const buscador = r.estadoCarga === 'REVISAR' ? `<div class="fila" style="margin-top:8px"><input class="col" id="gq${k}" placeholder="¿No está? Buscar otra solicitud: N°, TONS, box, programa o código PD" onkeydown="if(event.key==='Enter')App.buscarSolGuia(${k})"><button class="btn sec" onclick="App.buscarSolGuia(${k})">🔎 Buscar</button></div><div id="gqr${k}"></div>` : '';
        return `<div class="tarjeta guia" id="guia${k}"><div class="fila entre"><h2 style="margin:0">Guía N° ${esc(g.salida)}</h2><span class="estado ${chip[0]}">${chip[1]}</span></div>
          <div class="muted">${esc(g.fecha)} ${esc(g.hora)} · ${esc(g.sillon)} → <b>${esc(g.box || 'box no reconocido')}</b>${g.observacion ? ' · “' + esc(g.observacion) + '”' : ''} · ${g.lineas.length} producto(s)</div>
          ${g.codigo ? `<p class="aviso ok">Código <b>${esc(g.codigo)}</b> en la guía: se proponen las solicitudes preparadas con ese código.</p>` : ''}
          ${r.duplicada ? `<p class="aviso">Esta guía ya se cargó el ${fecha(r.duplicada.fecha_carga, true)} por ${esc(r.duplicada.cargado_por)}. No se vuelve a descontar.</p>` : ''}
          ${apl ? `<p class="aviso ok">Guía cargada. Solicitudes rebajadas: ${r.resultado.solicitudes.filter(s => s.recibe).map(s => esc(s.id) + ' (' + esc(s.estado_nuevo) + ')').join(', ') || 'ninguna'}${r.resultado.aprendidos ? ' · ' + r.resultado.aprendidos + ' código(s) AVIS aprendidos' : ''}.</p>` : ''}
          ${r.estadoCarga !== 'DUPLICADA' ? `${apl ? '' : '<h3>¿A qué solicitudes corresponde?</h3>' + cand + buscador}<h3>${apl ? 'Resultado' : 'Así quedará'}</h3><div id="sim${k}">${htmlSimulacion(apl ? r.resultado : r.simulacion, apl)}</div>` : ''}
          ${r.estadoCarga === 'REVISAR' ? `<p><button class="btn ok bloque" onclick="App.aplicarGuia(${k})">✓ Confirmar y rebajar</button></p>` : ''}</div>`;
      }).join('');
  }
  async function elegirSolGuia(k, id, v) {
    const r = S.guias[k]; r.seleccion = v ? r.seleccion.concat([id]) : r.seleccion.filter(x => x !== id);
    await intentar(async () => {
      const sel = {}; sel[r.guia.salida] = r.seleccion;
      const n = (await api('revisarGuias', { guias: [r.original], selecciones: sel }, { silencioso: true }))[0];
      Object.assign(r, { simulacion: n.simulacion, seleccion: n.seleccion, candidatas: n.candidatas });
      pintarGuias();
    });
  }
  async function refrescarGuiasPendientes() {
    const pend = S.guias.filter(g => g.estadoCarga === 'REVISAR');
    if (!pend.length) return;
    const sel = {}; pend.forEach(g => sel[g.guia.salida] = g.seleccion);
    const rev = await api('revisarGuias', { guias: pend.map(g => g.original), selecciones: sel }, { silencioso: true });
    pend.forEach((g, i) => { const n = rev[i]; if (n.error) return; Object.assign(g, { simulacion: n.simulacion, seleccion: n.seleccion, candidatas: n.candidatas, duplicada: n.duplicada });
      if (n.duplicada) g.estadoCarga = 'DUPLICADA'; });
  }
  async function aplicarGuiaN(k) {
    const r = S.guias[k];
    r.resultado = await api('aplicarGuia', { guia: r.original, ids: r.seleccion });
    r.estadoCarga = 'APLICADA';
  }
  async function aplicarGuia(k) {
    const r = S.guias[k];
    if (!r.seleccion.length && !confirm('No eligió ninguna solicitud. ¿Registrar la guía sin rebajar solicitudes?')) return;
    await intentar(async () => { await aplicarGuiaN(k); await refrescarGuiasPendientes(); toast('Guía ' + r.guia.salida + ' cargada.'); S.inicio = null; cargarInicio(); pintarGuias(); });
  }
  async function aplicarTodasGuias() {
    const ks = S.guias.map((g, k) => g.estadoCarga === 'REVISAR' ? k : -1).filter(k => k >= 0);
    if (!confirm('¿Confirmar las ' + ks.length + ' guías con las solicitudes marcadas en cada una?')) return;
    let n = 0;
    await intentar(async () => {
      for (const k of ks) {
        if (S.guias[k].estadoCarga !== 'REVISAR') continue;
        await aplicarGuiaN(k); n++; await refrescarGuiasPendientes();
      }
    });
    toast(n + ' guía(s) cargadas.'); S.inicio = null; cargarInicio(); pintarGuias();
  }
  /* ---- Buscar cualquier solicitud para emparejarla a mano ---- */
  function htmlBuscados(L, accion) {
    return L.length ? L.map(x => `<div class="item-sol"><span><b>${esc(x.id)}</b> · ${fecha(x.fecha)} · ${esc(x.nombre)}<br><span class="muted pequeno">${esc([x.box, x.turno, x.programa].filter(Boolean).join(' · '))} · <span class="estado ${COLOR_EST[x.estado] || 'e-gris'}">${esc(x.estado)}</span>${x.guia_avis ? ' · guía ' + esc(x.guia_avis) : ''}${x.codigo ? ' · ' + esc(x.codigo) : ''} · ${x.n_items} producto(s)</span></span>
      <button class="btn sec chico" onclick="${accion}'${x.id}')">＋ Agregar</button></div>`).join('') : '<p class="muted">Sin resultados.</p>';
  }
  async function buscarSolGuia(k) {
    const q = $('#gq' + k).value.trim();
    await intentar(async () => { const L = await api('buscarSolicitudes', { q }, { silencioso: true }); $('#gqr' + k).innerHTML = htmlBuscados(L, 'App.agregarSolGuia(' + k + ','); });
  }
  function agregarSolGuia(k, id) { const r = S.guias[k]; if (!r.seleccion.includes(id)) elegirSolGuia(k, id, true); }

  /* ---- Editar una guía cargada: datos, productos y solicitudes asociadas ---- */
  async function abrirGuiaSalida(salida) {
    await intentar(async () => {
      const L = await api('guiasCargadas', {}, { silencioso: true });
      const g = L.find(x => x.salida === String(salida) && x.estado === 'APLICADA');
      if (!g) return toast('No se encontró la guía ' + salida + '.', true);
      cerrarModal(); S.filtro.guiasTab = 'CARGADAS'; S.vista = 'guias'; render(); await editarGuia(g.id);
    });
  }
  async function editarGuia(id) {
    $('#gv').innerHTML = '<div class="vacio"><div class="spinner"></div></div>';
    await intentar(async () => {
      const [D] = await Promise.all([api('guiaDetalle', { id }, { silencioso: true }), asegurarCatalogo()]);
      S.gEdit = D; S.gEdit.sel = D.ids.slice(); S.gEdit.extra = [];
      D.guia.lineas.forEach(l => { l.texto = l.nombre || l.descripcion; });
      pintarEditorGuia();
    });
  }
  function nombresProd() {
    const m = {}; S.catalogo.forEach(p => { m[p.nombre] = p.id; });
    (S.gEdit ? S.gEdit.guia.lineas : []).forEach(l => { if (l.producto_id && l.nombre) m[l.nombre] = l.producto_id; });
    return m;
  }
  function pintarEditorGuia() {
    const D = S.gEdit, g = D.guia, el = $('#gv'); if (!el) return;
    const fIso = /^(\d{2})\/(\d{2})\/(\d{4})$/.test(g.fecha) ? g.fecha.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1') : g.fecha;
    const cands = D.candidatas.concat(D.extra.filter(x => !D.candidatas.some(c => c.id === x.id)));
    el.innerHTML = `<div class="tarjeta"><div class="fila entre"><h2 style="margin:0">Editar guía N° ${esc(g.salida)}</h2><button class="btn sec chico" onclick="App.cerrarEditorGuia()">← Volver</button></div>
      <p class="muted pequeno">Corrija lo que haga falta y presione <b>Guardar y recalcular</b>: las solicitudes asociadas (las de antes y las de ahora) se recalculan con todas sus guías.</p>
      <h3>Datos de la guía</h3>
      <div class="fila"><div class="col"><label>N° de salida</label><input id="geSal" inputmode="numeric" value="${esc(g.salida)}"></div>
        <div class="col"><label>Fecha</label><input id="geFec" type="date" value="${esc(fIso)}"></div><div class="col"><label>Hora</label><input id="geHor" type="time" value="${esc(g.hora)}"></div></div>
      <div class="fila"><div class="col"><label>Box</label><select id="geBox">${(D.boxes.includes(g.box) || !g.box ? D.boxes : [g.box].concat(D.boxes)).map(b => `<option ${b === g.box ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></div>
        <div class="col"><label>Código de preparación (PD)</label><input id="geCod" value="${esc(g.codigo)}" placeholder="Ej.: PD-00042"></div></div>
      <label>Observación de la guía</label><input id="geObs" value="${esc(g.observacion)}" maxlength="300">
      <h3>Productos despachados</h3>
      <div class="tabla-wrap"><table class="tedit"><thead><tr><th>Producto (nombre en AVIS)</th><th class="num">Cantidad (UD)</th><th>Lote</th><th>Vence</th><th></th></tr></thead><tbody>
      ${g.lineas.map((l, i) => `<tr><td><input list="dlCatG" value="${esc(l.texto)}" onchange="App.geLinea(${i},'texto',this.value)">${l.producto_id || !l.texto ? '' : '<br><span class="pequeno muted">No está en el catálogo: no se descuenta</span>'}</td>
        <td><input type="number" min="0" step="1" style="width:90px;text-align:right" value="${l.cantidad}" onchange="App.geLinea(${i},'cantidad',this.value)"></td>
        <td><input style="width:110px" value="${esc(l.lote)}" onchange="App.geLinea(${i},'lote',this.value)"></td><td><input style="width:105px" value="${esc(l.vence)}" placeholder="dd/mm/aaaa" onchange="App.geLinea(${i},'vence',this.value)"></td>
        <td><button class="btn peligro chico" onclick="App.geQuitarLinea(${i})">✕</button></td></tr>`).join('')}</tbody></table></div>
      <datalist id="dlCatG">${S.catalogo.map(p => `<option value="${esc(p.nombre)}">`).join('')}</datalist>
      <p><button class="btn sec chico" onclick="App.geAgregarLinea()">＋ Agregar producto</button></p>
      <h3>Solicitudes que recibe esta guía</h3>
      ${cands.length ? cands.map(c => `<label class="check-sol"><input type="checkbox" ${D.sel.includes(c.id) ? 'checked' : ''} onchange="App.geElegir('${c.id}',this.checked)">
        <span><b>${esc(c.id)}</b> · ${fecha(c.fecha)} · ${esc(c.nombre)}<br><span class="muted pequeno">${esc([c.box, c.turno, c.programa].filter(Boolean).join(' · '))} · <span class="estado ${COLOR_EST[c.estado] || 'e-gris'}">${esc(c.estado)}</span>${c.guia_avis ? ' · guía ' + esc(c.guia_avis) : ''}${c.codigo ? ' · ' + esc(c.codigo) : ''}${c.por_codigo ? ' · <span class="estado e-verde">por código</span>' : ''}</span></span></label>`).join('') : '<p class="muted">No hay solicitudes candidatas.</p>'}
      <div class="fila" style="margin-top:8px"><input class="col" id="geQ" placeholder="Buscar otra solicitud: N°, TONS, box, programa o código PD" onkeydown="if(event.key==='Enter')App.geBuscar()"><button class="btn sec" onclick="App.geBuscar()">🔎 Buscar</button></div><div id="geQr"></div>
      <div class="fila" style="margin-top:14px"><button class="btn sec col" onclick="App.geSimular()">👁 Ver cómo queda</button><button class="btn ok col" onclick="App.geGuardar()">✓ Guardar y recalcular</button></div>
      <div id="geSim">${D.simulacion ? '<h3>Situación actual</h3>' + htmlSimulacion(D.simulacion, true) : ''}</div></div>`;
  }
  function geLinea(i, campo, v) {
    const l = S.gEdit.guia.lineas[i];
    if (campo === 'texto') { leerCabeceraGuia(); const id = nombresProd()[v.trim()]; l.texto = v.trim(); l.producto_id = id || ''; l.nombre = id ? v.trim() : ''; l.descripcion = v.trim(); if (!id) l.codigo = ''; setTimeout(pintarEditorGuia, 0); }
    else if (campo === 'cantidad') l.cantidad = Math.max(0, Math.round(Number(v) || 0));
    else l[campo] = v.trim();
  }
  function geQuitarLinea(i) { leerCabeceraGuia(); S.gEdit.guia.lineas.splice(i, 1); pintarEditorGuia(); }
  function geAgregarLinea() { leerCabeceraGuia(); S.gEdit.guia.lineas.push({ texto: '', producto_id: '', nombre: '', descripcion: '', codigo: '', cantidad: 1, lote: '', vence: '' }); pintarEditorGuia(); }
  function geElegir(id, v) { const D = S.gEdit; D.sel = v ? D.sel.concat([id]) : D.sel.filter(x => x !== id); }
  async function geBuscar() {
    const q = $('#geQ').value.trim();
    await intentar(async () => { const L = await api('buscarSolicitudes', { q }, { silencioso: true }); $('#geQr').innerHTML = htmlBuscados(L, 'App.geAgregarSol('); S.gEdit.buscados = L; });
  }
  function geAgregarSol(id) {
    const D = S.gEdit, x = (D.buscados || []).find(b => b.id === id); leerCabeceraGuia();
    if (x && !D.candidatas.some(c => c.id === id) && !D.extra.some(c => c.id === id)) D.extra.push(x);
    if (!D.sel.includes(id)) D.sel.push(id);
    pintarEditorGuia();
  }
  function leerCabeceraGuia() {
    const g = S.gEdit.guia, v = id => ($('#' + id) ? $('#' + id).value.trim() : '');
    if (!$('#geSal')) return;
    const f = v('geFec');
    Object.assign(g, { salida: v('geSal'), fecha: /^\d{4}-\d{2}-\d{2}$/.test(f) ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : f, hora: v('geHor'), box: v('geBox'), codigo: v('geCod'), observacion: v('geObs') });
  }
  function datosEditorGuia() {
    leerCabeceraGuia();
    const g = S.gEdit.guia;
    return { id: g.id, ids: S.gEdit.sel, guia: { salida: g.salida, fecha: g.fecha, hora: g.hora, box: g.box, codigo: g.codigo, observacion: g.observacion,
      lineas: g.lineas.filter(l => l.texto && l.cantidad > 0).map(l => ({ producto_id: l.producto_id, descripcion: l.producto_id ? l.nombre : l.texto, codigo: l.producto_id ? l.codigo : '', cantidad: l.cantidad, lote: l.lote, vence: l.vence, presentacion: l.presentacion || '' })) } };
  }
  async function geSimular() {
    await intentar(async () => { const r = await api('simularGuiaEditada', datosEditorGuia()); $('#geSim').innerHTML = '<h3>Así quedará</h3>' + htmlSimulacion(r.simulacion, false); $('#geSim').scrollIntoView({ behavior: 'smooth' }); });
  }
  async function geGuardar() {
    await intentar(async () => {
      await api('editarGuia', datosEditorGuia());
      toast('Guía guardada y solicitudes recalculadas.'); S.inicio = null; cargarInicio(); S.gEdit = null; pintarGuiasCargadas();
    });
  }
  function cerrarEditorGuia() { S.gEdit = null; pintarGuiasCargadas(); }

  async function pintarGuiasCargadas() {
    if (S.gEdit) return pintarEditorGuia();
    $('#gv').innerHTML = '<div class="vacio"><div class="spinner"></div></div>';
    await intentar(async () => {
      const L = S.guiasCargadas = await api('guiasCargadas', {}, { silencioso: true });
      if (S.vista !== 'guias') return;
      $('#gv').innerHTML = L.length ? L.map(x => `<div class="tarjeta"><div class="fila entre"><b>Guía N° ${esc(x.salida)}</b><span class="estado ${x.estado === 'ANULADA' ? 'e-gris' : 'e-verde'}">${x.estado === 'ANULADA' ? 'Anulada' : 'Cargada'}</span></div>
        <div class="muted">${fecha(x.fecha_guia)} ${esc(x.hora || '')} · ${esc(x.box)}${x.codigo ? ' · código ' + esc(x.codigo) : ''}${x.observacion ? ' · “' + esc(x.observacion) + '”' : ''}<br>Cargada ${fecha(x.fecha_carga, true)} por ${esc(x.cargado_por)}${x.editado_por ? ' · editada por ' + esc(x.editado_por) + ' el ' + fecha(x.fecha_edicion, true) : ''} · solicitudes: ${esc(x.solicitudes || 'ninguna')}
          ${x.n_faltantes ? ` · <span class="estado e-rojo">${x.n_faltantes} no despachado(s)</span>` : ''}${x.n_cambios ? ` · <span class="estado e-naranja">${x.n_cambios} cambio(s)</span>` : ''}</div>
        <details><summary class="pequeno">Ver productos (${x.items.length})</summary>${x.items.map(i => `<div class="item-sol"><span>${esc(i.codigo)} ${esc(i.nombre)}<br><span class="muted pequeno">${esc(i.resultado)}</span></span><b>${num(i.cantidad)}</b></div>`).join('')}</details>
        ${x.estado === 'APLICADA' ? `<div class="fila" style="margin-top:8px"><button class="btn sec chico" onclick="App.editarGuia('${x.id}')">✏ Editar guía y solicitudes</button><button class="btn peligro chico" onclick="App.anularGuia('${x.id}','${x.salida}')">🗑 Quitar guía</button></div>` : ''}</div>`).join('')
        : '<div class="vacio">Aún no se han cargado guías de despacho.</div>';
    });
  }
  async function anularGuia(id, salida) {
    if (!confirm('¿Quitar la guía ' + salida + '? Sus solicitudes se recalculan sin ella (con las otras guías que tengan o con lo registrado a mano). Después puede volver a cargarla.')) return;
    await intentar(async () => { const r = await api('anularGuia', { id }); toast('Guía quitada: ' + r.solicitudes + ' solicitud(es) recalculadas.'); S.inicio = null; cargarInicio(); S.gEdit = null; pintarGuiasCargadas(); });
  }
  function pintarFaltantesTab() {
    const h = new Date(), d1 = S.filtro.fDesde || isoD(new Date(h.getFullYear(), h.getMonth(), 1)), d2 = S.filtro.fHasta || isoD(h);
    $('#gv').innerHTML = `<div class="tarjeta"><h2>Lo pedido que no se despachó</h2><p class="muted">Suma, por producto, lo que las TONS pidieron y no se entregó (según las guías AVIS y las entregas registradas), y los cambios de producto. Sirve para considerarlo en el pedido mensual a Droguería y Bodega Central.</p>
      <div class="fila"><div class="col"><label>Desde</label><input type="date" id="fDesde" value="${d1}"></div><div class="col"><label>Hasta</label><input type="date" id="fHasta" value="${d2}"></div></div>
      <p><button class="btn" onclick="App.verFaltantes()">Ver</button></p></div><div id="fRes"></div>`;
    verFaltantes();
  }
  function htmlFaltantes(F) {
    return `<p class="muted">${fecha(F.desde)} al ${fecha(F.hasta)} · ${F.solicitudes} solicitud(es) atendidas.</p>` +
      (F.faltantes.length ? `<div class="tabla-wrap"><table><thead><tr><th>Producto</th><th class="num">No despachado</th><th>Equivale a</th><th>Planilla</th><th>Box</th><th>Solicitudes</th></tr></thead><tbody>
        ${F.faltantes.map(f => `<tr><td>${esc(f.nombre)}</td><td class="num"><b>${num(f.cantidad)}</b></td><td>${f.unidad_pack ? num(f.equivale) + ' ' + esc(f.unidad_pack) : ''}</td><td class="pequeno">${f.planilla === 'FARMACIA' ? 'Droguería' : (f.planilla === 'BODEGA' ? 'Bodega Central' : '')}${f.producto_planilla ? ': ' + esc(f.producto_planilla) : ''}</td><td>${esc(f.boxes.join(', '))}</td><td class="pequeno">${esc(f.solicitudes.join(', '))}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="aviso ok">No hay productos pendientes de despacho en el período. 👍</p>') +
      (F.cambios.length ? `<h3>🔄 Cambios de producto</h3><div class="tabla-wrap"><table><thead><tr><th>Se pidió</th><th>Se despachó</th><th>Cambio</th><th class="num">Cantidad</th><th class="num">Veces</th></tr></thead><tbody>
        ${F.cambios.map(c => `<tr class="cambio"><td>${esc(c.pedido)}</td><td><b>${esc(c.despachado)}</b></td><td>${esc(c.cambio)}</td><td class="num">${num(c.cantidad)}</td><td class="num">${c.veces}</td></tr>`).join('')}</tbody></table></div>` : '') +
      (F.faltantes.length || F.cambios.length ? `<p><button class="btn sec chico" onclick="App.excelFaltantes()">⬇ Descargar Excel</button></p>` : '');
  }
  async function verFaltantes(desde, hasta) {
    const enModal = !!desde;
    if (!enModal) { desde = $('#fDesde').value; hasta = $('#fHasta').value; S.filtro.fDesde = desde; S.filtro.fHasta = hasta; $('#fRes').innerHTML = '<div class="vacio"><div class="spinner"></div></div>'; }
    await intentar(async () => {
      const F = S.faltantes = await api('faltantes', { desde, hasta }, { silencioso: !enModal });
      if (enModal) modal(`<h2>No despachado en el período</h2>${htmlFaltantes(F)}<p><button class="btn sec bloque" onclick="App.cerrarModal()">Cerrar</button></p>`);
      else if ($('#fRes')) $('#fRes').innerHTML = htmlFaltantes(F);
    });
  }
  async function excelFaltantes() {
    const F = S.faltantes; if (!F) return;
    await intentar(async () => {
      await cargarXLSX();
      const wb = XLSX.utils.book_new();
      const a = [['Producto AVIS', 'No despachado (UD)', 'Equivale a', 'Unidad', 'Planilla', 'Producto en planilla', 'Box', 'Solicitudes']].concat(F.faltantes.map(f =>
        [f.nombre, f.cantidad, f.unidad_pack ? f.equivale : '', f.unidad_pack, f.planilla === 'FARMACIA' ? 'Droguería' : (f.planilla === 'BODEGA' ? 'Bodega Central' : ''), f.producto_planilla, f.boxes.join(', '), f.solicitudes.join(', ')]));
      const ws = XLSX.utils.aoa_to_sheet(a); ws['!cols'] = [{ wch: 48 }, { wch: 14 }, { wch: 10 }, { wch: 8 }, { wch: 14 }, { wch: 40 }, { wch: 16 }, { wch: 30 }];
      XLSX.utils.book_append_sheet(wb, ws, 'No despachado');
      if (F.cambios.length) {
        const b = [['Se pidió', 'Se despachó', 'Cambio', 'Cantidad', 'Veces', 'Solicitudes']].concat(F.cambios.map(c => [c.pedido, c.despachado, c.cambio, c.cantidad, c.veces, c.solicitudes.join(', ')]));
        const wb2 = XLSX.utils.aoa_to_sheet(b); wb2['!cols'] = [{ wch: 44 }, { wch: 44 }, { wch: 32 }, { wch: 10 }, { wch: 8 }, { wch: 30 }];
        XLSX.utils.book_append_sheet(wb, wb2, 'Cambios de producto');
      }
      XLSX.writeFile(wb, 'No_despachado_' + F.desde + '_al_' + F.hasta + '.xlsx');
    });
  }

  // <parser-guia>
  /** Lee el texto posicionado de una guía AVIS "Despacho Unidades Internas" (pdf.js) y devuelve encabezado y líneas.
   *  paginas: [{ items: [{ s, x, y, w }] }] con y medido desde arriba. */
  function parsearGuiaAvis(paginas) {
    var RX_NUM = /^\d{1,3}(\.\d{3})*,\d+$|^\d+,\d+$/, RX_FECHA = /^\d{2}\/\d{2}\/\d{4}$/;
    function lim(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
    function num(s) { return Number(String(s).replace(/\./g, '').replace(',', '.')) || 0; }
    var g = { salida: '', fecha: '', hora: '', sillon: '', observacion: '', items: [], paginas: paginas.length };
    var col = null;
    paginas.forEach(function (pg, np) {
      var its = pg.items.filter(function (i) { return lim(i.s); }).map(function (i) { return { s: lim(i.s), x: i.x, y: i.y, w: i.w || 0 }; });
      function busca(re) { return its.filter(function (i) { return re.test(i.s); }); }
      var titulo = busca(/Despacho Unidades Internas\//)[0];
      var hDesc = busca(/^Descripci/)[0];
      if (np === 0) {
        var ySup = titulo ? titulo.y : (hDesc ? hDesc.y - 20 : 9999);
        var cab = its.filter(function (i) { return i.y < ySup - 2; });
        g.cabecera = cab.map(function (i) { return i.s; }).join(' ');
        var hs = cab.filter(function (i) { return /^Salida$/i.test(i.s); })[0];
        if (hs) {
          var bajo = cab.filter(function (i) { return /^\d{5,}$/.test(i.s) && Math.abs(i.x - hs.x) < 30 && i.y > hs.y && i.y - hs.y < 25; })
            .sort(function (a, b) { return a.y - b.y; })[0];
          if (bajo) g.salida = bajo.s;
        }
        var fh = cab.filter(function (i) { return /^\d{2}\/\d{2}\/\d{4}\s+\d{1,2}:\d{2}/.test(i.s); })[0];
        if (fh) { g.fecha = fh.s.slice(0, 10); g.hora = fh.s.slice(10).trim(); }
        var m = titulo && titulo.s.match(/>\s*(.+?)\s*\/\s*Gu[ií]a/i);
        if (m) g.sillon = m[1];
        if (!g.sillon) { var sl = cab.filter(function (i) { return /^SILL[OÓ]N\b/i.test(i.s); })[0]; if (sl) g.sillon = sl.s; }
        var hg = cab.filter(function (i) { return /^Gu[ií]a de Despacho$/i.test(i.s); })[0];
        if (!g.fecha) { var f2 = cab.filter(function (i) { return RX_FECHA.test(i.s); })[0]; if (f2) g.fecha = f2.s; }
        if (hg) {
          var xMax = hs ? hs.x - 20 : 9999;
          g.observacion = cab.filter(function (i) { return i.y > hg.y + 2 && i.x < xMax && !RX_FECHA.test(i.s); })
            .sort(function (a, b) { return a.y - b.y || a.x - b.x; }).map(function (i) { return i.s; }).join(' ');
        }
      }
      if (hDesc) {
        var hdr = function (re) { return its.filter(function (i) { return re.test(i.s) && Math.abs(i.y - hDesc.y) < 14; }).sort(function (a, b) { return a.x - b.x; }); };
        var hPres = hdr(/^Presentaci/)[0], hUni = hdr(/^Unidad$/)[0], hValor = hdr(/^(Valor|Unitario)$/)[0], hLote = hdr(/^Lote$/)[0], hUbi = hdr(/^Ubicaci/)[0];
        var hProv = hdr(/Proveedor$/)[0];
        col = {
          desc: hProv ? hProv.x + hProv.w - 3 : hDesc.x - 14,
          pres: hPres ? hPres.x - 2 : hDesc.x + 50,
          uni: hUni ? hUni.x - 2 : (hPres ? hPres.x + 48 : hDesc.x + 100),
          valor: hValor ? hValor.x - 4 : 300,
          lote: hLote ? hLote.x - 16 : 420,
          ubi: hUbi ? hUbi.x - 2 : 465,
          top: Math.max.apply(null, its.filter(function (i) { return Math.abs(i.y - hDesc.y) < 14; }).map(function (i) { return i.y; })) + 3
        };
      }
      if (!col) return;
      var top = hDesc ? col.top : 0;
      var tot = its.filter(function (i) { return /^Total\s*:?$/.test(i.s) && i.y > top; }).sort(function (a, b) { return a.y - b.y; })[0];
      var fin = tot ? tot.y - 2 : 1e9;
      var zona = its.filter(function (i) { return i.y > top && i.y < fin; });
      var codigos = zona.filter(function (i) { return /^\d{3,8}$/.test(i.s) && i.x + i.w < col.desc - 2; }).sort(function (a, b) { return a.y - b.y; });
      if (!codigos.length) return;
      function lineas(x0, x1) {
        var sel = zona.filter(function (i) { return i.x >= x0 && i.x < x1; }).sort(function (a, b) { return a.y - b.y || a.x - b.x; });
        var out = [];
        sel.forEach(function (i) { var u = out[out.length - 1]; if (u && Math.abs(u.y - i.y) < 2.5) u.s += ' ' + i.s; else out.push({ s: i.s, y: i.y }); });
        return out;
      }
      // reparte las líneas de una columna entre los códigos: cada bloque queda centrado en la línea de su código
      function grupos(lin) {
        var out = [], k0 = 0;
        codigos.forEach(function (c, j) {
          var resto = codigos.length - j - 1, mejor = null;
          for (var k = 1; k <= lin.length - k0 - resto; k++) {
            var cen = (lin[k0].y + lin[k0 + k - 1].y) / 2, dd = Math.abs(cen - c.y);
            if (mejor === null || dd < mejor[0] - 0.01) mejor = [dd, k];
          }
          var n = j === codigos.length - 1 ? lin.length - k0 : (mejor ? mejor[1] : 0);
          out.push(lin.slice(k0, k0 + n)); k0 += n;
        });
        return out;
      }
      var D = grupos(lineas(col.desc, col.pres)), P = grupos(lineas(col.pres, col.uni));
      codigos.forEach(function (c, j) {
        var fila = zona.filter(function (i) { return Math.abs(i.y - c.y) < 3; });
        var cant = fila.filter(function (i) { return i.x >= col.uni && i.x < col.valor && RX_NUM.test(i.s); }).sort(function (a, b) { return a.x - b.x; })[0];
        var lote = fila.filter(function (i) { return i.x >= col.lote && i.x < col.ubi; }).map(function (i) { return i.s; }).join('');
        var vence = fila.filter(function (i) { return i.x >= col.ubi && RX_FECHA.test(i.s); })[0];
        g.items.push({ codigo: c.s, descripcion: lim(D[j].map(function (l) { return l.s; }).join(' ')), presentacion: lim(P[j].map(function (l) { return l.s; }).join(' ')),
          cantidad: cant ? num(cant.s) : 0, lote: lote, vence: vence ? vence.s : '' });
      });
    });
    return g;
  }
  // </parser-guia>

  /* ================= Calendario de abastecimiento (pedido central y repaso) ================= */
  const TIPO_CAL = { CENTRAL: ['Pedido central', 'e-azul'], REPASO: ['Repaso', 'e-verde'] };
  const DIAS_L = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const diaLargo = ymd => { const m = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? DIAS_L[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] + ' ' + m[3] + '/' + m[2] : ymd; };
  const cuandoTxt = n => n === 0 ? 'hoy' : (n === 1 ? 'mañana' : 'en ' + n + ' días');
  /** Aviso en la app de la próxima fecha del calendario (desde 7 días antes). */
  function bannerCalendario() {
    const c = S.inicio && S.inicio.calendario && S.inicio.calendario[0];
    if (!c || c.dias_faltan > 7) return '';
    const col = c.tipo === 'REPASO' ? 'var(--verde)' : 'var(--azul)';
    return `<div class="tarjeta" style="border-left:5px solid ${col};border-radius:0 12px 12px 0;padding:10px 14px">📅 <b style="color:${col}">${esc(c.nombre)} ${cuandoTxt(c.dias_faltan)}</b> · ${esc(diaLargo(c.fecha))}
      <br><span class="muted pequeno">${c.tipo === 'REPASO' ? 'Solo esenciales de Droguería y solo lo que falte' : 'Pedido completo de las dos planillas'}${c.dias_cubrir ? ' · cubre ' + c.dias_cubrir + ' días, hasta el pedido central del ' + fecha(c.proximo_central) : ''}${c.nota ? ' · ' + esc(c.nota) : ''}</span>
      ${puede('CORTE') && S.vista !== 'corte' ? `<br><button class="btn chico" style="margin-top:6px" onclick="App.ir('corte')">Preparar el corte</button>` : ''}</div>`;
  }
  async function vCalendario() {
    V('<div class="vacio"><div class="spinner"></div></div>');
    await intentar(async () => {
      const [C, F] = await Promise.all([api('calendario', {}, { silencioso: true }), api('filasRepaso', {}, { silencioso: true })]);
      S.cal = { fechas: C.fechas.map(f => ({ fecha: f.fecha, tipo: f.tipo, nota: f.nota || '' })), info: C, filas: F, esen: new Set(C.esenciales), plR: C.planillas_repaso, avisos: C.aviso_dias, sucio: false };
      pintarCalendario();
    });
  }
  function infoCal(lista) {
    // días a cubrir hasta el siguiente central, calculados con las fechas en edición
    const ord = lista.slice().sort((a, b) => a.fecha < b.fecha ? -1 : 1);
    return ord.map(x => { const sig = ord.find(y => y.tipo === 'CENTRAL' && y.fecha > x.fecha); return Object.assign({}, x, { sig: sig ? sig.fecha : '', dias: sig ? Math.round((new Date(sig.fecha) - new Date(x.fecha)) / 864e5) : null }); });
  }
  function pintarCalendario() {
    const K = S.cal, hoy = isoD(new Date()), L = infoCal(K.fechas);
    const filasF = L.map(x => { const k = K.fechas.indexOf(K.fechas.find(y => y.fecha === x.fecha && y.tipo === x.tipo));
      return `<tr class="${x.fecha < hoy ? 'muted' : ''}"><td><input type="date" value="${x.fecha}" onchange="App.calCampo(${k},'fecha',this.value)" style="padding:6px"></td>
        <td><select onchange="App.calCampo(${k},'tipo',this.value)" style="padding:6px"><option value="CENTRAL" ${x.tipo === 'CENTRAL' ? 'selected' : ''}>Pedido central</option><option value="REPASO" ${x.tipo === 'REPASO' ? 'selected' : ''}>Repaso</option></select></td>
        <td class="pequeno">${esc(diaLargo(x.fecha).split(' ')[0])}</td><td class="num">${x.dias === null ? '—' : x.dias}</td>
        <td><input value="${esc(x.nota)}" placeholder="Nota" onchange="App.calCampo(${k},'nota',this.value)" style="padding:6px;min-width:120px"></td>
        <td><button class="btn peligro chico" onclick="App.calQuitar(${k})">✕</button></td></tr>`; }).join('');
    const filasRep = K.filas.filas.filter(f => K.plR.includes(f.planilla));
    const q = normal(S.filtro.calQ || '');
    const dia = K.filas.informe ? K.filas.informe.dias : null;
    $('#vista').innerHTML = `${bannerCalendario()}
      <div class="tarjeta"><h2>📅 Calendario de abastecimiento</h2>
        <p class="muted">Fechas del CESFAM en el calendario de la CMVM. El <b>pedido central</b> cubre hasta el siguiente pedido central; el <b>repaso</b> pide solo los esenciales que falten para llegar a él. La columna «Cubre» muestra esos días.</p>
        <label>Importar el calendario del cuatrimestre (Excel de la CMVM)</label><input type="file" id="calFile" accept=".xlsx,.xls" multiple onchange="App.importarCalendario(this.files)">
        <p class="muted pequeno">La app busca «CIENFUEGOS» en cada mes y distingue el pedido central del repaso por el color de la celda (si no puede, la primera fecha del mes es el central). Revise y presione Guardar.</p>
        <div class="tabla-wrap"><table class="tedit"><thead><tr><th>Fecha</th><th>Tipo</th><th>Día</th><th class="num">Cubre (días)</th><th>Nota</th><th></th></tr></thead><tbody>${filasF || '<tr><td colspan="6" class="muted">Sin fechas. Importe el calendario o agréguelas.</td></tr>'}</tbody></table></div>
        <div class="fila" style="margin-top:8px"><button class="btn sec chico" onclick="App.calAgregar()">＋ Agregar fecha</button><button class="btn ok chico" ${K.sucio ? '' : 'disabled'} onclick="App.guardarCalendario()">Guardar calendario${K.sucio ? ' *' : ''}</button></div></div>
      <div class="tarjeta"><h2>Repaso: productos esenciales</h2>
        <p class="muted">En el repaso solo se piden estos productos, y solo lo que falte para llegar al próximo pedido central (si el saldo alcanza, quedan en 0). ${K.filas.informe ? `Consumo según el último informe AVIS (${esc(K.filas.informe.desde)} al ${esc(K.filas.informe.hasta)}, ${dia} días).` : 'Importe un informe AVIS en Corte para ver el consumo.'}</p>
        <div class="fila"><label class="check"><input type="checkbox" id="plRF" ${K.plR.includes('FARMACIA') ? 'checked' : ''} onchange="App.calPlanillas()"> Repaso en Farmacia / Droguería</label><label class="check"><input type="checkbox" id="plRB" ${K.plR.includes('BODEGA') ? 'checked' : ''} onchange="App.calPlanillas()"> Repaso en Bodega Central</label></div>
        <div class="fila"><input class="col" type="search" placeholder="Buscar producto de la planilla…" value="${esc(S.filtro.calQ || '')}" oninput="App.calBuscar(this.value)">
          <button class="btn sec chico" onclick="App.calProponer()">Proponer según consumo</button><button class="btn sec chico" onclick="App.calNinguno()">Ninguno</button></div>
        <p class="pequeno"><b id="nEsen">${K.esen.size}</b> esenciales marcados.</p>
        <div class="tabla-wrap" style="max-height:420px;overflow:auto"><table><thead><tr><th></th><th>Producto (planilla)</th><th>Unidad</th><th class="num">Consumo del período</th><th class="num">Por semana</th></tr></thead><tbody>
        ${filasRep.filter(f => !q || normal(f.producto).includes(q)).map(f => `<tr><td><input type="checkbox" ${K.esen.has(f.clave) ? 'checked' : ''} onchange="App.calEsencial('${f.clave}',this.checked)" style="width:20px;height:20px"></td>
          <td>${esc(f.producto)}${K.plR.length > 1 ? ' <span class="muted pequeno">(' + (f.planilla === 'FARMACIA' ? 'Droguería' : 'Bodega') + ')</span>' : ''}</td><td>${esc(f.unidad || '')}</td><td class="num">${f.consumo ? num(f.consumo) : ''}</td><td class="num">${f.consumo && dia ? num(Math.round(f.consumo / dia * 7 * 10) / 10) : ''}</td></tr>`).join('')}</tbody></table></div>
        <h3>Avisos</h3><p class="muted pequeno">Correo a quienes hacen el corte y aviso en la app. Días antes de cada fecha en que se envía el correo (0 = el mismo día), separados por coma.</p>
        <input id="calAv" value="${esc(K.avisos)}" placeholder="3,1,0" style="max-width:160px">
        <p><button class="btn ok" onclick="App.guardarEsenciales()">Guardar esenciales y avisos</button></p></div>`;
  }
  function calCampo(k, f, v) { S.cal.fechas[k][f] = v; S.cal.sucio = true; pintarCalendario(); }
  function calQuitar(k) { S.cal.fechas.splice(k, 1); S.cal.sucio = true; pintarCalendario(); }
  function calAgregar() { S.cal.fechas.push({ fecha: isoD(new Date()), tipo: 'CENTRAL', nota: '' }); S.cal.sucio = true; pintarCalendario(); }
  function calBuscar(v) { S.filtro.calQ = v; clearTimeout(S.tCalQ); S.tCalQ = setTimeout(() => { const p = document.activeElement && document.activeElement.selectionStart; pintarCalendario(); const i = document.querySelector('#vista input[type=search]'); if (i) { i.focus(); try { i.setSelectionRange(p, p); } catch (e) {} } }, 250); }
  function calEsencial(k, v) { v ? S.cal.esen.add(k) : S.cal.esen.delete(k); $('#nEsen').textContent = S.cal.esen.size; }
  function calProponer() {
    const fs = S.cal.filas.filas.filter(f => S.cal.plR.includes(f.planilla) && f.consumo > 0);
    if (!fs.length) return toast('No hay consumo en el último informe AVIS: importe uno en Corte.', true);
    fs.forEach(f => S.cal.esen.add(f.clave)); toast(fs.length + ' productos con consumo marcados. Desmarque los que no sean esenciales.'); pintarCalendario();
  }
  function calNinguno() { S.cal.esen.clear(); pintarCalendario(); }
  function calPlanillas() { S.cal.plR = [$('#plRF').checked ? 'FARMACIA' : '', $('#plRB').checked ? 'BODEGA' : ''].filter(Boolean); pintarCalendario(); }
  async function guardarCalendario() {
    const L = S.cal.fechas.filter(x => x.fecha);
    const rep = L.map(x => x.fecha).filter((x, i, a) => a.indexOf(x) !== i);
    if (rep.length) return toast('Hay fechas repetidas: ' + rep.map(fecha).join(', '), true);
    await intentar(async () => { const C = await api('guardarCalendario', { fechas: L, reemplazar_todo: true }); S.cal.sucio = false; S.cal.info = C; S.inicio = null; cargarInicio(); toast('Calendario guardado (' + C.fechas.length + ' fechas).'); pintarCalendario(); });
  }
  async function guardarEsenciales() {
    if (!S.cal.plR.length) return toast('Elija al menos una planilla para el repaso.', true);
    await intentar(async () => { await api('guardarEsenciales', { filas: [...S.cal.esen], planillas_repaso: S.cal.plR, aviso_dias: $('#calAv').value }); toast('Esenciales y avisos guardados.'); });
  }
  /** Lee el Excel del calendario de la CMVM: una hoja por mes, días en filas y centros en las celdas de arriba. */
  async function importarCalendario(files) {
    files = Array.from(files || []); if (!files.length) return;
    await intentar(async () => {
      await cargarXLSX();
      const meses = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
      const nuevas = [], avisos = [];
      for (const file of files) {
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellStyles: true, cellDates: true });
        const anioArch = (file.name.match(/20\d\d/) || [])[0];
        const encontradas = [];
        for (const sh of wb.SheetNames) {
          const ws = wb.Sheets[sh], rng = XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
          let mes = meses.indexOf(normal(sh).toUpperCase().trim()), anio = anioArch ? +anioArch : new Date().getFullYear();
          for (let r = 0; r <= Math.min(4, rng.e.r); r++) for (let c = 0; c <= rng.e.c; c++) {
            const cel = ws[XLSX.utils.encode_cell({ r, c })]; if (!cel) continue;
            if (cel.v instanceof Date) { mes = cel.v.getMonth(); anio = cel.v.getFullYear(); }
            else if (typeof cel.v === 'string' && mes < 0) { const m = meses.indexOf(normal(cel.v).toUpperCase().trim()); if (m >= 0) mes = m; }
          }
          if (mes < 0) { avisos.push('Hoja «' + sh + '»: no se reconoció el mes.'); continue; }
          const diaDe = v => { if (typeof v === 'number' && v >= 1 && v <= 31) return v; const m = String(v || '').match(/(?:^|\s)(\d{1,2})\s*$/); return m && +m[1] <= 31 ? +m[1] : null; };
          for (let r = 0; r <= rng.e.r; r++) for (let c = 0; c <= rng.e.c; c++) {
            const cel = ws[XLSX.utils.encode_cell({ r, c })];
            if (!cel || typeof cel.v !== 'string' || !/CIENFUEGOS/i.test(cel.v)) continue;
            let d = null;
            for (let rr = r + 1; rr <= Math.min(r + 8, rng.e.r) && d === null; rr++) { const x = ws[XLSX.utils.encode_cell({ r: rr, c })]; if (x) d = diaDe(x.v); }
            if (d === null) { avisos.push(sh + ': no se encontró el día de la celda ' + XLSX.utils.encode_cell({ r, c })); continue; }
            const s = cel.s && cel.s.fgColor ? (cel.s.fgColor.rgb || ('t' + cel.s.fgColor.theme)) : '';
            encontradas.push({ fecha: anio + '-' + String(mes + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'), color: s, mes: anio * 12 + mes });
          }
        }
        // color del pedido central = el que más se repite en la primera fecha de cada mes
        const porMes = {}; encontradas.forEach(e => (porMes[e.mes] = porMes[e.mes] || []).push(e));
        const votos = {}; Object.values(porMes).forEach(l => { l.sort((a, b) => a.fecha < b.fecha ? -1 : 1); votos[l[0].color] = (votos[l[0].color] || 0) + 1; });
        const colorCentral = Object.keys(votos).sort((a, b) => votos[b] - votos[a])[0];
        const colores = new Set(encontradas.map(e => e.color)), usarColor = colores.size === 2 && colorCentral;
        Object.values(porMes).forEach(l => l.forEach((e, i) => nuevas.push({ fecha: e.fecha, tipo: usarColor ? (e.color === colorCentral ? 'CENTRAL' : 'REPASO') : (i === 0 ? 'CENTRAL' : 'REPASO'), nota: '' })));
      }
      if (!nuevas.length) return toast('No se encontró «CIENFUEGOS» en el archivo.', true);
      const mesesN = new Set(nuevas.map(x => x.fecha.slice(0, 7)));
      S.cal.fechas = S.cal.fechas.filter(x => !mesesN.has(x.fecha.slice(0, 7))).concat(nuevas);
      S.cal.sucio = true; pintarCalendario();
      modal(`<h2>Calendario leído</h2><p>${nuevas.length} fechas en ${mesesN.size} meses: ${nuevas.filter(x => x.tipo === 'CENTRAL').length} pedidos centrales y ${nuevas.filter(x => x.tipo === 'REPASO').length} repasos.</p>
        ${avisos.length ? '<p class="aviso">' + avisos.map(esc).join('<br>') + '</p>' : ''}<p class="muted">Revise la tabla y presione <b>Guardar calendario</b>.</p><p><button class="btn bloque" onclick="App.cerrarModal()">Revisar</button></p>`);
    });
    const i = $('#calFile'); if (i) i.value = '';
  }
  /** En el paso 2 del corte: tipo y días a cubrir según la próxima fecha del calendario. */
  function ctTipoCambio(p) {
    p = p || 'ct';
    const C = S.ctCal; if (!C) return;
    const f = $('#' + p + 'Fecha').value, tipo = $('#' + p + 'Tipo').value;
    const sig = C.fechas.filter(x => x.tipo === 'CENTRAL' && x.fecha > f)[0];
    const dias = sig ? Math.round((new Date(sig.fecha) - new Date(f)) / 864e5) : (tipo === 'REPASO' ? 15 : 30);
    $('#' + p + 'Dias').value = dias;
    $('#' + p + 'Expl').innerHTML = (tipo === 'REPASO'
      ? `<b>Repaso</b>: solo ${C.planillas_repaso.map(p => p === 'FARMACIA' ? 'Farmacia / Droguería' : 'Bodega Central').join(' y ')}, solo los ${C.esenciales.length} productos esenciales y solo lo que falte`
      : '<b>Pedido central</b>: las dos planillas completas') + (sig ? `, para cubrir <b>${dias} días</b> hasta el pedido central del ${fecha(sig.fecha)}.` : ` (no hay un pedido central siguiente en el calendario: se usan ${dias} días; ajústelo si corresponde).`)
      + (tipo === 'REPASO' && !C.esenciales.length ? ' <span class="estado e-rojo">Falta definir los esenciales en Más → Calendario de abastecimiento.</span>' : '');
  }

  /* ================= ADMIN: corte ================= */
  async function vCorte() {
    if (S.corte) return pintarCorte();
    V('<div class="vacio"><div class="spinner"></div></div>');
    await intentar(async () => {
      const [imps, cortes, cal] = await Promise.all([api('importesAvis', {}, { silencioso: true }), api('cortes', {}, { silencioso: true }), api('calendario', {}, { silencioso: true }).catch(() => null)]);
      if (S.vista !== 'corte') return;
      const ult = imps[0]; S.ctCal = cal;
      const hoy = isoD(new Date()), prox = cal ? cal.fechas.find(x => x.fecha >= hoy) : null;
      V(`${bannerCalendario()}<div class="tarjeta"><h2>1. Importar informe AVIS del período</h2>
        <p class="muted">En AVIS abra <b>Reportes → Farmacia → Informe Completo de Productos</b> de la bodega dental, seleccione el período, presione <b>Ctrl+A</b> y <b>Ctrl+C</b>, y pegue aquí. También puede subir el informe exportado. Solo se usan los productos de las dos planillas oficiales; el resto se omite.</p>
        <textarea id="avisTxt" placeholder="Pegue aquí el informe completo de AVIS…"></textarea>
        <div class="fila"><div class="col"><label>O suba el informe exportado (Excel, PDF o CSV)</label><input type="file" id="avisPdf" accept=".xls,.xlsx,.csv,.htm,.html,.pdf,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></div></div>
        <div class="fila"><div class="col"><label>Desde (si no viene en el informe)</label><input type="date" id="avDesde"></div><div class="col"><label>Hasta</label><input type="date" id="avHasta"></div></div>
        <p><button class="btn" onclick="App.importarAvis()">Importar informe</button> <button class="btn sec" onclick="App.ir('consolidado')">📋 Consolidación solo de la App</button></p>
        ${ult ? `<p class="muted">Último informe: ${fecha(ult.desde)} al ${fecha(ult.hasta)} · ${ult.n_productos} productos · importado ${fecha(ult.fecha, true)} por ${esc(ult.usuario)}${ult.n_sin_catalogo ? ` · ${ult.n_sin_catalogo} sin planilla omitidos` : ''}</p>` : ''}</div>
        <div class="tarjeta"><h2>2. Generar corte (borrador editable)</h2>
        ${ult ? `<div class="fila"><div class="col"><label>Informe AVIS</label><select id="ctImp">${imps.map(i => `<option value="${i.id}">${fecha(i.desde)} al ${fecha(i.hasta)} (${i.id})</option>`).join('')}</select></div>
          <div class="col"><label>% de seguridad sobre el consumo</label><input type="number" id="ctSeg" min="0" max="300" placeholder="Según configuración (20 %)"></div></div>
          <div class="fila"><div class="col"><label>Tipo de pedido</label><select id="ctTipo" onchange="App.ctTipoCambio()"><option value="CENTRAL" ${prox && prox.tipo === 'REPASO' ? '' : 'selected'}>Pedido central</option><option value="REPASO" ${prox && prox.tipo === 'REPASO' ? 'selected' : ''}>Repaso</option></select></div>
            <div class="col"><label>Fecha del calendario</label><input type="date" id="ctFecha" value="${prox ? prox.fecha : hoy}" onchange="App.ctTipoCambio()"></div>
            <div class="col"><label>Días a cubrir</label><input type="number" id="ctDias" min="1" max="120"></div></div>
          <p class="pequeno" id="ctExpl"></p>
          <p class="muted pequeno">Pedido sugerido = consumo diario × días a cubrir × (1 + % seguridad) − saldo, redondeado hacia arriba y nunca negativo. El consumo diario sale del informe AVIS (consumo ÷ días del período). Consumo y saldo se convierten a la unidad de cada planilla (ej. guantes en cajas de 100).${prox ? '' : ' <a href="#" onclick="App.ir(\'calendario\');return false">Cargar el calendario de abastecimiento</a>.'}</p>
          <p><button class="btn" onclick="App.crearCorte()">Generar corte</button></p>` : '<p class="muted">Primero importe un informe AVIS.</p>'}</div>
        <div class="tarjeta"><h2>Cortes anteriores</h2>${cortes.length ? cortes.map(c => `<div class="item-sol"><span><b>${esc(c.id)}</b> <span class="estado ${TIPO_CAL[c.tipo][1]}">${TIPO_CAL[c.tipo][0]}</span>${c.fecha_entrega ? ' · ' + fecha(c.fecha_entrega) : ''} · informe ${fecha(c.desde)} al ${fecha(c.hasta)}<br><span class="muted pequeno">Creado ${fecha(c.creado, true)} por ${esc(c.creado_por)}${c.rehecho_por ? ' · rehecho ' + fecha(c.fecha_rehecho, true) + ' por ' + esc(c.rehecho_por) : ''}</span></span>
          <span><span class="estado ${{ BORRADOR: 'e-amarillo', CONFORME: 'e-azul', ENVIADO_PARCIAL: 'e-azul', ENVIADO_TODO: 'e-verde' }[c.estado] || 'e-gris'}">${esc(c.estado.replace('_', ' '))}</span><br><span class="fila" style="margin-top:4px;gap:4px"><button class="btn sec chico" onclick="App.abrirCorte('${c.id}')">Abrir</button><button class="btn sec chico" title="Volver a calcular" onclick="App.rehacerCorteForm('${c.id}')">↻ Rehacer</button><button class="btn peligro chico" title="Eliminar corte" onclick="App.eliminarCorte('${c.id}')">🗑</button></span></span></div>`).join('') : '<p class="muted">Sin cortes aún.</p>'}</div>`);
      if ($('#ctTipo')) ctTipoCambio();
    });
  }
  async function importarAvis() {
    const texto = $('#avisTxt').value.trim(), file = $('#avisPdf').files[0];
    if (!texto && !file) return toast('Pegue el informe o seleccione el PDF.', true);
    const d = { texto, desde: $('#avDesde').value, hasta: $('#avHasta').value };
    if (!texto && file) {
      if (file.size > 15e6) return toast('El archivo supera 15 MB.', true);
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') d.archivo = { nombre: file.name, mime: file.type, data: await leerArchivo(file) };
      else { const ok = await intentar(async () => { Object.assign(d, await leerAvisExcel(file)); return true; }); if (!ok) return; }
    }
    await intentar(async () => {
      const r = await api('importarAvis', d);
      modal(`<h2>Informe importado</h2><p>Período <b>${fecha(r.desde)} al ${fecha(r.hasta)}</b>${r.bodega ? '<br><span class="muted">' + esc(r.bodega) + '</span>' : ''}</p>
        <div class="kpis"><div class="kpi"><b>${r.filas}</b><span>filas leídas</span></div><div class="kpi"><b>${r.con_consumo}</b><span>con consumo</span></div><div class="kpi"><b>${r.con_saldo}</b><span>con saldo</span></div></div>
        <p><span class="estado e-verde">${r.usados} productos de las planillas oficiales</span> quedaron registrados para el corte.</p>
        ${r.omitidos && r.omitidos.length ? `<details><summary class="muted">${r.omitidos.length} productos de AVIS no están en las planillas y se omitieron${r.omitidos.some(x => x.consumo > 0) ? ` (${r.omitidos.filter(x => x.consumo > 0).length} con consumo)` : ''}</summary>
          <p class="muted pequeno">No entran al catálogo ni al corte. Si alguno es un nombre AVIS nuevo de un insumo de las planillas, agréguelo en Catálogo → + Nuevo con su fila y vuelva a importar el informe.</p>
          <p class="muted pequeno">${r.omitidos.map(x => esc(x.nombre) + (x.consumo > 0 ? ' · <b>consumo ' + num(x.consumo) + '</b>' : '')).join('<br>')}</p></details>` : ''}
        ${r.no_leidas && r.no_leidas.length ? `<p class="muted">Líneas no reconocidas (revise si falta algo):</p><p class="muted pequeno">${r.no_leidas.map(esc).join('<br>')}</p>` : ''}
        <p><button class="btn bloque" onclick="App.cerrarModal();App.ir('corte')">Continuar</button></p>`);
    });
  }
  /** Lee el Informe Completo de Productos exportado a Excel desde AVIS (xls, xlsx, csv o html). */
  function numCL(v) {
    if (typeof v === 'number') return v;
    let t = String(v || '').replace(/[$\s]/g, ''); if (!t) return 0;
    if (/^-?[\d.]+,\d+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = parseFloat(t.replace(',', '.')); return isNaN(n) ? 0 : n;
  }
  function fechaCL(v) {
    if (v instanceof Date) return String(v.getDate()).padStart(2, '0') + '/' + String(v.getMonth() + 1).padStart(2, '0') + '/' + v.getFullYear();
    if (typeof v === 'number' && v > 20000 && v < 80000) { const o = XLSX.SSF.parse_date_code(v); return String(o.d).padStart(2, '0') + '/' + String(o.m).padStart(2, '0') + '/' + o.y; }
    const m = String(v || '').match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/); return m ? m[1].padStart(2, '0') + '/' + m[2].padStart(2, '0') + '/' + m[3] : '';
  }
  const aISO = f => { const m = String(f).match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
  async function leerAvisExcel(file) {
    await cargarXLSX();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true, raw: true });
    for (const n of wb.SheetNames) {
      const a = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });
      const iH = a.findIndex(r => { const h = r.map(sinTilde); return h.some(x => x.startsWith('descrip')) && h.some(x => x.startsWith('consumo')) && h.some(x => x.startsWith('saldo')); });
      if (iH < 0) continue;
      const h = a[iH].map(sinTilde), col = f => h.findIndex(f);
      const cD = col(x => x.startsWith('descrip')), cC = col(x => x.startsWith('consumo')), cS = col(x => x.startsWith('saldo')), cV = col(x => x.includes('venc')), cK = col(x => x === 'codigo');
      let desde = '', hasta = '', bodega = '';
      a.slice(0, iH).forEach(r => r.forEach((c, k) => { const t = sinTilde(c);
        const sig = () => r.slice(k + 1).find(x => String(x).trim() && String(x).trim() !== ':');
        if (t.startsWith('desde')) desde = fechaCL(t.replace(/^desde\s*:?/, '').trim() ? c : sig());
        if (t.startsWith('hasta')) hasta = fechaCL(t.replace(/^hasta\s*:?/, '').trim() ? c : sig());
        if (t.startsWith('farmacia/bodega')) bodega = String(String(c).split(':')[1] || sig() || '').trim(); }));
      const filas = a.slice(iH + 1).map(r => ({ codigo: cK >= 0 ? String(r[cK]).trim() : '', nombre: String(r[cD] || '').trim(), vencimiento: cV >= 0 ? fechaCL(r[cV]) : '', consumo: numCL(r[cC]), saldo: numCL(r[cS]) }))
        .filter(f => f.nombre && !/^total/i.test(f.nombre));
      if (filas.length) return { filas, nombre_archivo: file.name, bodega, desde: $('#avDesde').value || aISO(desde), hasta: $('#avHasta').value || aISO(hasta) };
    }
    throw new Error('No se encontraron las columnas Descripción, Consumo y Saldo en el archivo. Verifique que sea el "Informe Completo de Productos" de AVIS.');
  }

  async function crearCorte() {
    await intentar(async () => {
      S.corte = await api('crearCorte', { importe_id: $('#ctImp').value, seguridad: $('#ctSeg').value, tipo: $('#ctTipo').value, fecha_entrega: $('#ctFecha').value, dias_cubrir: $('#ctDias').value });
      S.cambiosCorte = {}; S.filtro.corteTab = S.corte.planillas[0]; S.filtro.soloPedido = S.corte.tipo === 'REPASO'; pintarCorte();
    });
  }
  async function abrirCorte(id) { await intentar(async () => { S.corte = await api('corte', { id }); S.cambiosCorte = {}; S.filtro.corteTab = S.filtro.corteTab || 'FARMACIA'; pintarCorte(); }); }
  function pintarCorte() {
    const c = S.corte, tab = c.planillas.includes(S.filtro.corteTab) ? S.filtro.corteTab : c.planillas[0], soloPed = S.filtro.soloPedido, edit = c.estado === 'BORRADOR';
    const items = c.items.filter(i => i.planilla === tab);
    const tot = pl => c.items.filter(i => i.planilla === pl && i.pedido > 0).length;
    const nCambios = Object.keys(S.cambiosCorte).length;
    let filas = '', sec = null;
    items.forEach(i => {
      if (tab === 'BODEGA' && i.seccion !== sec) { sec = i.seccion; filas += `<tr class="seccion"><td colspan="9">${esc(sec)}</td></tr>`; }
      if (soloPed && !(i.pedido > 0)) return;
      const k = i.planilla + '|' + i.fila, ch = S.cambiosCorte[k] || {};
      const val = f => ch[f] !== undefined ? ch[f] : (i[f] === null ? '' : i[f]);
      const inp = (f, cls) => edit ? `<input class="${cls || 'num'}" ${cls ? 'type="text"' : 'type="number" min="0" step="any"'} value="${esc(val(f))}" onchange="App.editarCorte('${k}','${f}',this.value)">` : esc(f === 'observacion' ? val(f) : num(val(f)));
      const det = i.productos_avis.map(p => `${p.nombre} (consumo ${p.consumo}, saldo ${p.saldo}${p.factor !== 1 ? ', ÷' + p.factor : ''})`).join('\n');
      filas += `<tr class="${S.cambiosCorte[k] ? 'modificado' : ''}${i.esencial === 'NO' ? ' muted' : ''}"><td title="${esc(det)}">${esc(i.producto_planilla)}${i.productos_avis.length ? '' : ' <span class="estado e-gris">sin AVIS</span>'}</td><td>${esc(i.unidad)}</td>
        <td class="num">${inp('consumo')}</td><td class="num">${inp('saldo')}</td><td class="num muted">${num(i.pedido_sugerido)}</td><td class="num">${inp('pedido')}</td>
        <td><span class="punto p-${i.conciliacion.color}" title="${esc(i.conciliacion.texto)}"></span> <span class="pequeno">${i.consumo_app === null ? '' : num(i.consumo_app)}</span></td>
        <td>${esc(i.vencimiento)}</td><td>${inp('observacion', 'obs')}</td></tr>`;
    });
    const archivos = pl => c.archivos && c.archivos[pl] ? `<span class="enlaces"><a href="${c.archivos[pl].sheet_url}" target="_blank">Ver planilla</a><a href="${c.archivos[pl].xlsx_url}" target="_blank">Excel</a><a href="${c.archivos[pl].pdf_url}" target="_blank">PDF</a></span>` : '';
    const env = pl => c.enviado_a && c.enviado_a[pl] ? `<span class="estado e-verde">Enviado ${fecha(c.enviado_a[pl].fecha, true)}</span>` : '';
    V(`<div class="tarjeta"><div class="fila entre"><div><h2 style="margin:0">${esc(c.id)} · ${fecha(c.desde)} al ${fecha(c.hasta)}</h2>
        <span class="estado ${TIPO_CAL[c.tipo][1]}">${TIPO_CAL[c.tipo][0]}</span>${c.fecha_entrega ? ' <b>' + esc(diaLargo(c.fecha_entrega)) + '</b>' : ''}${c.dias_cubrir ? ` · cubre ${c.dias_cubrir} días${c.proximo_central ? ' (hasta el central del ' + fecha(c.proximo_central) + ')' : ''}` : ''}<br>
        <span class="muted">Seguridad ${c.seguridad} % · ${esc(c.estado.replace('_', ' '))}${c.conforme_por ? ' · conforme por ' + esc(c.conforme_por) : ''}${c.tipo === 'REPASO' ? ' · solo esenciales; el resto queda en 0' : ''}${c.rehecho_por ? '<br>↻ Rehecho por ' + esc(c.rehecho_por) + ' el ' + fecha(c.fecha_rehecho, true) : ''}${(c.envio_anterior || []).length ? ' · <b>ya se había enviado</b> ' + c.envio_anterior.map(e => fecha(e.fecha, true)).join(', ') + ': debe enviarse de nuevo' : ''}</span></div>
        <button class="btn sec chico" onclick="App.salirCorte()">← Volver</button></div>
      <div class="fila" style="margin-top:10px">
        ${edit ? `<button class="btn chico" ${nCambios ? '' : 'disabled'} onclick="App.guardarCorte()">Guardar cambios${nCambios ? ' (' + nCambios + ')' : ''}</button>
          <button class="btn ok chico" onclick="App.conformarCorte()">✓ Conforme: generar planillas</button>
`
        : `<button class="btn ok chico" onclick="App.enviarCorteForm()">✉ Enviar por correo</button>${c.estado !== 'ENVIADO_TODO' ? '<button class="btn sec chico" onclick="App.reabrirCorte()">Reabrir para editar</button>' : ''}`}
        <button class="btn sec chico" onclick="App.rehacerCorteForm()">↻ Rehacer corte</button>
        <button class="btn peligro chico" onclick="App.eliminarCorte()">🗑 Eliminar corte</button>
        <button class="btn sec chico" onclick="App.verFaltantes('${String(c.desde).slice(0, 10)}','${String(c.hasta).slice(0, 10)}')">🚫 No despachado en el período</button></div>
      ${!edit ? `<p>${c.planillas.map(pl => (pl === 'FARMACIA' ? 'Farmacia/Droguería: ' : 'Bodega Central: ') + archivos(pl) + ' ' + env(pl)).join('<br>')}</p>` : ''}</div>
      <div class="chips" style="margin-bottom:8px">
        ${c.planillas.includes('FARMACIA') ? `<button class="chip ${tab === 'FARMACIA' ? 'activo' : ''}" onclick="App.filtrar('corteTab','FARMACIA')">Farmacia / Droguería (${tot('FARMACIA')} con pedido)</button>` : ''}
        ${c.planillas.includes('BODEGA') ? `<button class="chip ${tab === 'BODEGA' ? 'activo' : ''}" onclick="App.filtrar('corteTab','BODEGA')">Bodega Central (${tot('BODEGA')} con pedido)</button>` : ''}
        <button class="chip ${soloPed ? 'activo' : ''}" onclick="App.filtrar('soloPedido',${!soloPed})">Solo con pedido</button></div>
      ${`<div class="leyenda"><span><span class="punto p-verde"></span> AVIS y app coinciden</span><span><span class="punto p-amarillo"></span> diferencia ≤20 %</span><span><span class="punto p-rojo"></span> diferencia >20 %</span><span><span class="punto p-gris"></span> sin datos de la app</span><span>Mantenga el dedo o el mouse sobre el producto para ver los nombres AVIS que suma.</span></div>
      <div class="tabla-wrap"><table><thead><tr><th>Producto (planilla oficial)</th><th>Unidad</th><th class="num">Consumo</th><th class="num">Saldo</th><th class="num">Sugerido</th><th class="num">Pedido</th><th>Entregado app</th><th>Vence</th><th>Observación</th></tr></thead><tbody>${filas}</tbody></table></div>`}`);
  }
  function editarCorte(k, f, v) {
    const ch = S.cambiosCorte[k] = S.cambiosCorte[k] || {};
    ch[f] = v; const [planilla, fila] = k.split('|'); ch.planilla = planilla; ch.fila = Number(fila);
    const b = document.querySelector('[onclick="App.guardarCorte()"]'); if (b) { b.disabled = false; b.textContent = 'Guardar cambios (' + Object.keys(S.cambiosCorte).length + ')'; }
  }
  async function guardarCorte(silencioso) {
    const items = Object.values(S.cambiosCorte); if (!items.length) return true;
    return intentar(async () => { S.corte = await api('guardarCorte', { id: S.corte.id, items }); S.cambiosCorte = {}; if (!silencioso) { toast('Cambios guardados.'); pintarCorte(); } return true; });
  }
  async function conformarCorte() {
    if (!confirm('Se generarán las planillas oficiales (Excel y PDF) con los valores actuales. ¿Continuar?')) return;
    if (!(await guardarCorte(true))) return;
    await intentar(async () => { S.corte = await api('conformarCorte', { id: S.corte.id }); toast('Planillas generadas. Revíselas y luego envíelas.'); pintarCorte(); });
  }
  async function reabrirCorte() { await intentar(async () => { S.corte = await api('guardarCorte', { id: S.corte.id, reabrir: true }); pintarCorte(); }); }
  const ENVIADO = c => String(c.estado).indexOf('ENVIADO') === 0;
  async function corteDe(id) { return id && (!S.corte || S.corte.id !== id) ? api('corte', { id }) : S.corte; }
  /** Rehacer: vuelve a calcular el corte con otros parámetros (u otro informe AVIS), en cualquier estado. Conserva el N° del corte. */
  async function rehacerCorteForm(id) {
    if (!id && S.corte && Object.keys(S.cambiosCorte || {}).length && !confirm('Hay cambios sin guardar en este corte. ¿Descartarlos y continuar? (Para conservarlos, presione Cancelar y luego «Guardar cambios».)')) return;
    await intentar(async () => {
      const [c, imps, cal] = await Promise.all([corteDe(id), api('importesAvis', {}, { silencioso: true }), api('calendario', {}, { silencioso: true }).catch(() => null)]);
      S.ctCal = cal; S.rhCorte = c;
      const editados = (c.items || []).filter(i => (i.pedido !== null && i.pedido !== i.pedido_sugerido)).length;
      const f = c.fecha_entrega ? c.fecha_entrega.split('/').reverse().join('-') : isoD(new Date());
      modal(`<h2>↻ Rehacer ${esc(c.id)}</h2>
        <p class="muted">Se vuelve a calcular con los datos que elija. El corte conserva su número y queda en <b>borrador</b>${c.estado !== 'BORRADOR' ? '; las planillas generadas se reemplazan al marcarlo conforme de nuevo' : ''}.</p>
        ${ENVIADO(c) ? `<p class="aviso">Este corte <b>ya se envió por correo</b> (${Object.keys(c.enviado_a || {}).map(p => p === 'FARMACIA' ? 'Droguería' : 'Bodega Central').join(' y ')}). Al rehacerlo quedará como no enviado y deberá enviarlo otra vez; el envío anterior queda registrado.</p>
          <label class="check"><input type="checkbox" id="rhForzar"> Entiendo, quiero rehacerlo</label>` : ''}
        <label>Informe AVIS</label><select id="rhImp">${imps.map(i => `<option value="${i.id}" ${i.id === c.importe_id ? 'selected' : ''}>${fecha(i.desde)} al ${fecha(i.hasta)} (${i.id})</option>`).join('')}</select>
        <div class="fila"><div class="col"><label>Tipo de pedido</label><select id="rhTipo" onchange="App.ctTipoCambio('rh')"><option value="CENTRAL" ${c.tipo === 'CENTRAL' ? 'selected' : ''}>Pedido central</option><option value="REPASO" ${c.tipo === 'REPASO' ? 'selected' : ''}>Repaso</option></select></div>
          <div class="col"><label>Fecha del calendario</label><input type="date" id="rhFecha" value="${f}" onchange="App.ctTipoCambio('rh')"></div></div>
        <div class="fila"><div class="col"><label>Días a cubrir</label><input type="number" id="rhDias" min="1" max="120" value="${c.dias_cubrir || ''}"></div>
          <div class="col"><label>% de seguridad</label><input type="number" id="rhSeg" min="0" max="300" value="${c.seguridad}"></div></div>
        <p class="pequeno" id="rhExpl"></p>
        <label class="check"><input type="checkbox" id="rhCons" ${editados ? 'checked' : ''}> Conservar lo escrito a mano (pedidos distintos del sugerido y observaciones)${editados ? ` · ${editados} ${editados === 1 ? 'pedido editado' : 'pedidos editados'}` : ''}</label>
        <p class="muted pequeno">Sin marcar, todo vuelve al pedido sugerido. Consumo y saldo siempre se toman del informe AVIS elegido.</p>
        <div class="fila"><button class="btn sec" onclick="App.cerrarModal()">Cancelar</button><button class="btn ok" onclick="App.rehacerCorte()">↻ Rehacer corte</button></div>`);
      if (cal) { const d = $('#rhDias').value; ctTipoCambio('rh'); if (d && c.dias_cubrir) $('#rhDias').value = d; }
    });
  }
  async function rehacerCorte() {
    const c = S.rhCorte; if (!c) return;
    if ($('#rhForzar') && !$('#rhForzar').checked) return toast('Marque la confirmación: el corte ya fue enviado.', true);
    await intentar(async () => {
      const r = await api('rehacerCorte', { id: c.id, importe_id: $('#rhImp').value, tipo: $('#rhTipo').value, fecha_entrega: $('#rhFecha').value, dias_cubrir: $('#rhDias').value,
        seguridad: $('#rhSeg').value, conservar: $('#rhCons').checked, forzar: !!$('#rhForzar') });
      cerrarModal(); S.corte = r; S.cambiosCorte = {}; S.filtro.corteTab = r.planillas[0];
      toast(`${r.id} rehecho${r.rehecho.conservados ? ' · ' + r.rehecho.conservados + ' líneas a mano conservadas' : ''}${r.rehecho.archivos_papelera ? ' · planillas anteriores a la papelera de Drive' : ''}.`);
      if (S.vista !== 'corte') ir('corte'); else pintarCorte();
    });
  }
  /** Eliminar un corte en cualquier estado. Si ya se envió o tiene recepciones, pide escribir BORRAR. */
  async function eliminarCorte(id) {
    await intentar(async () => {
      const c = await corteDe(id);
      const grave = ENVIADO(c);
      modal(`<h2>🗑 Eliminar ${esc(c.id)}</h2>
        <p>${TIPO_CAL[c.tipo][0]}${c.fecha_entrega ? ' · ' + esc(diaLargo(c.fecha_entrega)) : ''} · informe ${fecha(c.desde)} al ${fecha(c.hasta)} · <b>${esc(c.estado.replace('_', ' '))}</b></p>
        <p class="muted">Se borran el corte y sus líneas. ${grave ? 'Como ya se envió, las planillas de Drive se conservan como respaldo de lo enviado.' : (c.archivos && Object.keys(c.archivos).length ? 'Las planillas generadas en Drive se envían a la papelera.' : '')} Si tiene recepciones, estas se conservan con su comparación.</p>
        ${grave ? '<p class="aviso">Este corte ya se envió por correo. Escriba <b>BORRAR</b> para confirmar.</p><input id="elCorte" placeholder="BORRAR" autocomplete="off">' : ''}
        <div class="fila" style="margin-top:10px"><button class="btn sec" onclick="App.cerrarModal()">Cancelar</button><button class="btn peligro" onclick="App.eliminarCorteOk('${c.id}', ${grave})">Eliminar</button></div>`);
    });
  }
  async function eliminarCorteOk(id, grave) {
    if (grave && ($('#elCorte').value || '').trim().toUpperCase() !== 'BORRAR') return toast('Escriba BORRAR para confirmar.', true);
    await intentar(async () => {
      let r;
      try { r = await api('eliminarCorte', { id, forzar: grave }); }
      catch (e) { if (/Confirme/.test(e.message) && confirm(e.message + '\n\n¿Eliminar de todas formas?')) r = await api('eliminarCorte', { id, forzar: true }); else throw e; }
      cerrarModal(); if (S.corte && S.corte.id === id) S.corte = null;
      toast(id + ' eliminado' + (r.recepciones && r.recepciones.length ? ' (se conservan ' + r.recepciones.join(', ') + ')' : '') + '.'); vCorte();
    });
  }
  function salirCorte() { if (Object.keys(S.cambiosCorte).length && !confirm('Hay cambios sin guardar. ¿Salir igual?')) return; S.corte = null; S.cambiosCorte = {}; vCorte(); }
  function enviarCorteForm() {
    const c = S.corte;
    modal(`<h2>Enviar planillas por correo</h2>
      <p class="muted">${TIPO_CAL[c.tipo][0]}${c.fecha_entrega ? ' · ' + esc(diaLargo(c.fecha_entrega)) : ''}</p>
      ${c.planillas.includes('FARMACIA') ? `<label class="check"><input type="checkbox" id="evF" ${c.enviado_a && c.enviado_a.FARMACIA ? '' : 'checked'}> Planilla Farmacia → ${esc(c.destinatarios.FARMACIA || 'falta correo en Configuración')}</label>` : ''}
      ${c.planillas.includes('BODEGA') ? `<label class="check"><input type="checkbox" id="evB" ${c.enviado_a && c.enviado_a.BODEGA ? '' : 'checked'}> Planilla Bodega Central → ${esc(c.destinatarios.BODEGA || 'falta correo en Configuración')}</label>` : ''}
      <label>Mensaje adicional (opcional)</label><textarea id="evMsg"></textarea>
      <p class="muted pequeno">Se adjuntan Excel y PDF. Van con copia a los correos configurados y a su correo.</p>
      <div class="fila"><button class="btn ok col" onclick="App.enviarCorte()">Enviar</button><button class="btn sec col" onclick="App.cerrarModal()">Cancelar</button></div>`);
  }
  async function enviarCorte() {
    const planillas = []; if ($('#evF') && $('#evF').checked) planillas.push('FARMACIA'); if ($('#evB') && $('#evB').checked) planillas.push('BODEGA');
    if (!planillas.length) return toast('Seleccione al menos una planilla.', true);
    await intentar(async () => { S.corte = await api('enviarCorte', { id: S.corte.id, planillas, mensaje: $('#evMsg').value }); cerrarModal(); toast('Correo enviado.'); pintarCorte(); });
  }

  /* ================= ADMIN: recepción ================= */
  async function vRecepcion() {
    if (S.recep) return pintarRecepcion();
    V('<div class="vacio"><div class="spinner"></div></div>');
    await intentar(async () => {
      const [recs, cortes] = await Promise.all([api('recepciones', {}, { silencioso: true }), api('cortes', {}, { silencioso: true })]);
      if (S.vista !== 'recepcion') return;
      S.cortesLista = cortes.filter(c => c.estado !== 'BORRADOR');
      V(`<div class="tarjeta"><h2>Nueva recepción</h2>
        <div class="fila"><div class="col"><label>Despacho desde</label><select id="rPl"><option value="FARMACIA">Droguería (planilla Farmacia)</option><option value="BODEGA">Bodega Central Dental</option></select></div>
        <div class="col"><label>Corresponde al pedido (corte)</label><select id="rCo"><option value="">— Sin corte asociado —</option>${S.cortesLista.map(c => `<option value="${c.id}">${c.id} · ${fecha(c.desde)} al ${fecha(c.hasta)}</option>`).join('')}</select></div></div>
        <label>Orden de despacho de AVIS: pegue el texto (recomendado)</label>
        <textarea id="rTxt" placeholder="Abra la orden de despacho en AVIS, presione Ctrl+A y Ctrl+C, y pegue aquí…"></textarea>
        <label>y/o suba la guía o la OD escaneada (PDF o foto) como respaldo</label><input type="file" id="rFile" accept="application/pdf,image/*">
        <p class="muted pequeno">Si solo sube un escaneo, la app intenta leerlo; si no lo logra, queda como respaldo y usted registra lo recibido sobre la lista del pedido.</p>
        <p><button class="btn" onclick="App.leerDespacho()">Leer documento</button></p><div id="odPrev"></div></div>
        <div class="tarjeta"><h2>Recepciones anteriores</h2>${recs.length ? recs.map(r => `<div class="item-sol"><span><b>${esc(r.id)}</b> · ${r.planilla === 'FARMACIA' ? 'Droguería' : 'Bodega Central'}${r.n_od ? ' · OD ' + esc(r.n_od) : ''}<br><span class="muted pequeno">${fecha(r.fecha, true)} · ${esc(r.registrado_por)}</span></span>
          <span><span class="estado ${{ BORRADOR: 'e-amarillo', CERRADA: 'e-azul', ENVIADA: 'e-verde' }[r.estado]}">${esc(r.estado)}</span><br><button class="btn sec chico" style="margin-top:4px" onclick="App.abrirRecepcion('${r.id}')">Abrir</button></span></div>`).join('') : '<p class="muted">Sin recepciones aún.</p>'}</div>`);
    });
  }
  async function leerDespacho() {
    const texto = $('#rTxt').value.trim(), file = $('#rFile').files[0];
    const pl = $('#rPl').value, co = $('#rCo').value;
    if (!texto && !file && !co) return toast('Pegue la orden de despacho, suba un archivo o elija el corte.', true);
    const d = { texto };
    if (file) { if (file.size > 20e6) return toast('El archivo supera 20 MB.', true); d.archivo = { nombre: file.name, mime: file.type, data: file.type.startsWith('image/') && file.size > 3e6 ? await reducirImagenGrande(file) : await leerArchivo(file) }; }
    await intentar(async () => {
      const r = (texto || file) ? await api('leerDespacho', d) : { items: [], n_od: '', n_oa: '', archivo_id: '', origen: 'Manual', aviso: '' };
      S.od = Object.assign(r, { planilla: pl, corte_id: co });
      $('#odPrev').innerHTML = `${r.aviso ? `<p class="estado e-amarillo">${esc(r.aviso)}</p>` : ''}
        <div class="fila"><div class="col"><label>N° OD</label><input id="rOd" value="${esc(r.n_od)}"></div><div class="col"><label>N° OA asociada</label><input id="rOa" value="${esc(r.n_oa)}"></div></div>
        ${r.items.length ? `<p class="muted">${r.items.length} productos leídos${r.items.filter(i => !i.producto_id).length ? ` · <span class="estado e-amarillo">${r.items.filter(i => !i.producto_id).length} no están en el catálogo</span>` : ''}</p>
        <div class="tabla-wrap"><table><thead><tr><th>Código</th><th>Producto</th><th class="num">Solicitado</th><th class="num">Despacho</th><th>Lote</th><th>Vence</th></tr></thead><tbody>
        ${r.items.map(i => `<tr><td>${esc(i.codigo)}</td><td>${esc(i.nombre)}${i.producto_id ? '' : ' <span class="estado e-amarillo">fuera de catálogo</span>'}</td><td class="num">${num(i.solicitado)}</td><td class="num">${num(i.despachado)}</td><td>${esc(i.lotes.join(' / '))}</td><td>${esc(i.vencimientos.join(' / '))}</td></tr>`).join('')}</tbody></table></div>` : ''}
        <p><button class="btn ok" onclick="App.crearRecepcion()">Crear recepción y comparar</button></p>`;
    });
  }
  async function reducirImagenGrande(file) {
    const url = await leerArchivo(file);
    const img = await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = url; });
    const e = Math.min(1, 2200 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = img.width * e; c.height = img.height * e; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  }
  async function crearRecepcion() {
    const o = S.od;
    await intentar(async () => {
      S.recep = await api('crearRecepcion', { planilla: o.planilla, corte_id: o.corte_id, n_od: $('#rOd').value, n_oa: $('#rOa').value, archivo_id: o.archivo_id, origen: o.origen, items_od: o.items });
      S.cambiosRecep = {}; S.od = null; pintarRecepcion();
    });
  }
  async function abrirRecepcion(id) { await intentar(async () => { S.recep = await api('recepcion', { id }); S.cambiosRecep = {}; pintarRecepcion(); }); }
  function pintarRecepcion() {
    const r = S.recep, edit = r.estado === 'BORRADOR', f = S.filtro.recep || 'TODAS';
    const items = r.items.filter(x => f === 'TODAS' || x.evaluacion.color !== 'verde');
    const nC = Object.keys(S.cambiosRecep).length;
    V(`<div class="tarjeta"><div class="fila entre"><div><h2 style="margin:0">${esc(r.id)} · ${r.planilla === 'FARMACIA' ? 'Droguería' : 'Bodega Central'}</h2>
        <span class="muted">${r.n_od ? 'OD ' + esc(r.n_od) : 'Sin OD'}${r.n_oa ? ' · OA ' + esc(r.n_oa) : ''}${r.corte_id ? ' · pedido ' + esc(r.corte_id) : ''} · ${esc(r.estado)}</span></div>
        <button class="btn sec chico" onclick="App.salirRecepcion()">← Volver</button></div>
      <div class="kpis" style="margin-top:10px"><div class="kpi"><b style="color:var(--verde)">${r.resumen.verde}</b><span>conformes</span></div><div class="kpi"><b style="color:var(--amarillo)">${r.resumen.amarillo}</b><span>con observación</span></div><div class="kpi"><b style="color:var(--rojo)">${r.resumen.rojo}</b><span>diferencia crítica</span></div></div>
      ${r.archivo_url ? `<p class="enlaces"><a href="${r.archivo_url}" target="_blank">📎 Ver guía/OD original</a></p>` : ''}
      ${r.archivos && r.archivos.pdf_url ? `<p class="enlaces">Informe: <a href="${r.archivos.sheet_url}" target="_blank">Ver</a><a href="${r.archivos.xlsx_url}" target="_blank">Excel</a><a href="${r.archivos.pdf_url}" target="_blank">PDF</a></p>` : ''}
      <div class="fila">${edit ? `<button class="btn chico" ${nC ? '' : 'disabled'} onclick="App.guardarRecepcion()">Guardar${nC ? ' (' + nC + ')' : ''}</button><button class="btn ok chico" onclick="App.cerrarRecepcion()">✓ Cerrar y generar informe</button>`
        : `<button class="btn ok chico" onclick="App.enviarRecepcionForm()">✉ Enviar informe</button>${r.enviado_a ? '<span class="estado e-verde">Enviado ' + fecha(r.fecha_envio, true) + '</span>' : ''}`}</div>
      ${edit ? '<p class="muted pequeno">“Recibido” viene igual a lo despachado: corríjalo según el conteo físico. Unidades como las registra AVIS.</p>' : ''}
      <label>Observación general</label>${edit ? `<textarea id="rObs" onchange="App.editarRecep('_obs','',this.value)">${esc(r.observacion || '')}</textarea>` : `<p>${esc(r.observacion || '—')}</p>`}</div>
      <div class="chips" style="margin-bottom:8px"><button class="chip ${f === 'TODAS' ? 'activo' : ''}" onclick="App.filtrar('recep','TODAS')">Todas (${r.items.length})</button><button class="chip ${f === 'DIF' ? 'activo' : ''}" onclick="App.filtrar('recep','DIF')">Solo con diferencias (${r.resumen.amarillo + r.resumen.rojo})</button></div>
      <div class="tabla-wrap"><table><thead><tr><th>Producto (AVIS)</th><th class="num">Pedido</th><th class="num">Solicitado OA</th><th class="num">Despachado</th><th class="num">Recibido</th><th>Lote</th><th>Vence</th><th>Evaluación</th><th>Observación</th></tr></thead><tbody>
      ${items.map(x => { const k = (x.fila || '') + '|' + x.nombre_avis, ch = S.cambiosRecep[k] || {};
        const v = fld => ch[fld] !== undefined ? ch[fld] : (x[fld] === null ? '' : x[fld]);
        return `<tr class="${S.cambiosRecep[k] ? 'modificado' : ''}"><td>${esc(x.nombre_avis || x.producto_planilla)}${x.codigo_avis ? '<br><span class="muted pequeno">' + esc(x.codigo_avis) + '</span>' : ''}</td>
        <td class="num">${num(x.pedido)}</td><td class="num">${num(x.solicitado)}</td><td class="num">${num(x.despachado)}</td>
        <td class="num">${edit ? `<input class="num" type="number" min="0" step="any" value="${esc(v('recibido'))}" onchange="App.editarRecep('${esc(k)}','recibido',this.value)">` : num(x.recibido)}</td>
        <td class="pequeno">${esc(x.lote)}</td><td class="pequeno">${esc(x.vencimiento)}</td><td><span class="estado e-${x.evaluacion.color}">${esc(x.evaluacion.texto)}</span></td>
        <td>${edit ? `<input type="text" value="${esc(v('observacion'))}" onchange="App.editarRecep('${esc(k)}','observacion',this.value)">` : esc(x.observacion || '')}</td></tr>`; }).join('')}</tbody></table></div>`);
  }
  function editarRecep(k, f, v) {
    if (k === '_obs') { S.recepObs = v; S.cambiosRecep._obs = true; }
    else { const x = S.recep.items.find(i => ((i.fila || '') + '|' + i.nombre_avis) === k); const ch = S.cambiosRecep[k] = S.cambiosRecep[k] || { fila: x.fila, nombre_avis: x.nombre_avis }; ch[f] = v; }
    const b = document.querySelector('[onclick="App.guardarRecepcion()"]'); if (b) { b.disabled = false; b.textContent = 'Guardar (' + Object.keys(S.cambiosRecep).length + ')'; }
  }
  async function guardarRecepcion(silencioso) {
    const items = Object.keys(S.cambiosRecep).filter(k => k !== '_obs').map(k => S.cambiosRecep[k]);
    const d = { id: S.recep.id, items }; if (S.cambiosRecep._obs) d.observacion = S.recepObs;
    if (!items.length && !S.cambiosRecep._obs) return true;
    return intentar(async () => { S.recep = await api('guardarRecepcion', d); S.cambiosRecep = {}; if (!silencioso) { toast('Guardado.'); pintarRecepcion(); } return true; });
  }
  async function cerrarRecepcion() {
    if (!confirm('Se cerrará la recepción y se generará el informe de comparación. ¿Continuar?')) return;
    if (!(await guardarRecepcion(true))) return;
    await intentar(async () => { S.recep = await api('cerrarRecepcion', { id: S.recep.id }); toast('Informe generado.'); pintarRecepcion(); });
  }
  function salirRecepcion() { if (Object.keys(S.cambiosRecep).length && !confirm('Hay cambios sin guardar. ¿Salir igual?')) return; S.recep = null; S.cambiosRecep = {}; vRecepcion(); }
  function enviarRecepcionForm() {
    const r = S.recep;
    modal(`<h2>Enviar informe de recepción</h2><p>Para: <b>${esc(r.destinatario || 'falta correo en Configuración')}</b></p>
      ${r.archivo_url ? '<label class="check"><input type="checkbox" id="erG" checked> Adjuntar la guía/OD original</label>' : ''}
      <label>Mensaje adicional (opcional)</label><textarea id="erMsg" placeholder="Ej: solicito reponer los eyectores faltantes"></textarea>
      <div class="fila"><button class="btn ok col" onclick="App.enviarRecepcion()">Enviar</button><button class="btn sec col" onclick="App.cerrarModal()">Cancelar</button></div>`);
  }
  async function enviarRecepcion() {
    await intentar(async () => { S.recep = await api('enviarRecepcion', { id: S.recep.id, mensaje: $('#erMsg').value, adjuntar_guia: $('#erG') ? $('#erG').checked : false }); cerrarModal(); toast('Informe enviado.'); pintarRecepcion(); });
  }

  /* ================= ADMIN: catálogo ================= */
  async function vCatAdmin(forzar) {
    if (!S.admin || forzar) {
      V('<div class="vacio"><div class="spinner"></div></div>');
      const ok = await intentar(async () => { S.admin = await api('catalogoAdmin', {}, { silencioso: true }); return true; });
      if (!ok || S.vista !== 'catadmin') return;
    }
    const f = S.filtro.cat || 'VISIBLES';
    V(`<div class="buscador"><div class="fila"><input class="col" type="search" id="qa" placeholder="Buscar por nombre AVIS o código…" value="${esc(S.filtro.qa || '')}" oninput="App.buscarAdmin(this.value)">
      <button class="btn chico" onclick="App.editarProducto('')">+ Nuevo</button><button class="btn sec chico" onclick="App.importarFotosForm()">⬆ Importar fotos desde planilla</button></div>
      <div class="fila" style="margin-top:6px"><button class="btn sec chico" onclick="App.descargarClasificacion()">⬇ Descargar clasificación</button><button class="btn sec chico" onclick="App.importarClasifForm()">⬆ Importar clasificación</button><button class="btn peligro chico" onclick="App.borrarFotosForm()">🗑 Borrar todas las fotos</button></div>
      <div class="chips" style="margin-top:8px">${[['VISIBLES', 'Visibles para TONS'], ['OCULTOS', 'Ocultos'], ['SINFOTO', 'Visibles sin foto'], ['FARMACIA', 'Planilla Farmacia'], ['BODEGA', 'Planilla Bodega'], ['REVISAR', 'Revisar'], ['TODOS', 'Todos']].map(x =>
        `<button class="chip ${f === x[0] ? 'activo' : ''}" onclick="App.filtrar('cat','${x[0]}')">${x[1]}</button>`).join('')}</div></div>
      ${esAdmin() && sinPlanilla().length ? `<div class="tarjeta" style="border-left:4px solid #e0a800"><b>${sinPlanilla().length} productos de AVIS no están en las planillas oficiales.</b>
        <p class="muted pequeno">El catálogo debe contener solo los productos de las dos planillas de abastecimiento. Al quitarlos dejan de aparecer en la app; las solicitudes antiguas conservan su nombre.</p>
        <button class="btn peligro chico" onclick="App.depurarCatalogoForm()">Quitar del catálogo</button></div>` : ''}
      <div id="listaAdmin"></div>`);
    pintarCatAdmin();
  }
  function pintarCatAdmin() {
    const f = S.filtro.cat || 'VISIBLES', q = normal(S.filtro.qa || '').split(/\s+/).filter(Boolean);
    const l = S.admin.productos.filter(p => {
      if (f === 'VISIBLES' && !p.visible) return false; if (f === 'OCULTOS' && p.visible) return false; if (f === 'SINFOTO' && (!p.visible || p.tiene_foto)) return false;
      if (['FARMACIA', 'BODEGA'].includes(f) && p.planilla !== f) return false;
      if (f === 'REVISAR' && !(p.certeza && p.certeza !== 'ALTA') && !/revisar/i.test(p.nota)) return false;
      const t = normal(p.nombre_avis + ' ' + p.codigo_avis); return q.every(w => t.includes(w));
    });
    $('#listaAdmin').innerHTML = `<p class="muted pequeno">${l.length} productos</p>` + l.slice(0, 300).map(p => `<div class="producto" onclick="App.editarProducto('${p.id}')" style="cursor:pointer">
      <div class="nom">${esc(p.nombre_avis)}<small>${p.codigo_avis ? 'Cód. ' + esc(p.codigo_avis) + ' · ' : ''}${p.planilla === 'NINGUNA' ? 'Sin planilla' : esc(p.planilla) + ' fila ' + p.fila + (p.factor !== 1 ? ' · ÷' + p.factor : '') + (p.rol_mapeo === 'ALTERNATIVO' ? ' · alternativo' : '')}
      ${p.certeza && p.certeza !== 'ALTA' ? ` · <span class="estado e-amarillo">${esc(p.certeza)}</span>` : ''}</small></div>
      <span>${p.visible ? '<span class="estado e-verde">visible</span>' : '<span class="estado e-gris">oculto</span>'}</span>
      <label class="foto-btn" title="${p.tiene_foto ? 'Cambiar foto con la cámara' : 'Agregar foto con la cámara'}" onclick="event.stopPropagation()" style="display:grid;place-items:center;${p.tiene_foto ? '' : 'opacity:.55'}">📷<input type="file" accept="image/*" capture="environment" style="display:none" onchange="App.subirFoto('${p.id}',this.files[0],true)"></label></div>`).join('');
  }
  function editarProducto(id) {
    const p = id ? S.admin.productos.find(x => x.id === id) : { id: '', nombre_avis: '', codigo_avis: '', categoria: 'Insumos generales', planilla: 'FARMACIA', fila: '', factor: 1, rol_mapeo: 'PRINCIPAL', visible: true, nota: '' };
    const cats = [...new Set(S.admin.productos.map(x => x.categoria))].sort();
    modal(`<h2>${id ? 'Editar producto' : 'Nuevo producto'}</h2>
      <label>Nombre exactamente como en AVIS</label><input id="pN" value="${esc(p.nombre_avis)}">
      <p class="muted pequeno">Debe ser idéntico al de AVIS para que calcen inventario, cortes y despachos.</p>
      <div class="fila"><div class="col"><label>Código AVIS</label><input id="pC" value="${esc(p.codigo_avis)}"></div><div class="col"><label>Categoría</label><input id="pCat" list="lcats" value="${esc(p.categoria)}"><datalist id="lcats">${cats.map(c => `<option>${esc(c)}</option>`).join('')}</datalist></div></div>
      <div class="fila"><div class="col"><label>Planilla de pedido</label><select id="pPl" onchange="App.filasPlanilla()"><option value="FARMACIA">Farmacia / Droguería</option><option value="BODEGA">Bodega Central</option></select></div>
        <div class="col"><label>Rol en la fila</label><select id="pRol"><option value="PRINCIPAL">Principal</option><option value="ALTERNATIVO">Alternativo (también suma)</option></select></div></div>
      <label>Fila de la planilla</label><select id="pFi"></select>
      <label>Factor de conversión (unidades AVIS por unidad de la planilla)</label><input id="pFa" type="number" min="0.0001" step="any" value="${p.factor}">
      <p class="muted pequeno">Ej.: guantes 100 (AVIS cuenta guantes y la planilla pide cajas de 100); anestesia 50; tórulas de algodón 500.</p>
      <label class="check"><input type="checkbox" id="pVi" ${p.visible ? 'checked' : ''}> Visible para las TONS en la app</label>
      <label>Nota</label><input id="pNo" value="${esc(p.nota)}">
      ${id ? `<h3>Foto</h3><div id="pFoto" class="muted">${p.tiene_foto ? 'Cargando foto…' : 'Sin foto.'}</div>
        <div class="fila" style="margin-top:8px"><label class="btn sec chico" style="margin:0">📷 Tomar foto<input type="file" accept="image/*" capture="environment" style="display:none" onchange="App.subirFoto('${p.id}',this.files[0])"></label>
        <label class="btn sec chico" style="margin:0">🖼 Elegir de galería<input type="file" accept="image/*" style="display:none" onchange="App.subirFoto('${p.id}',this.files[0])"></label>
        ${p.tiene_foto ? `<button class="btn peligro chico" onclick="App.quitarFoto('${p.id}')">Quitar foto</button>` : ''}</div>` : ''}
      <div class="fila" style="margin-top:14px"><button class="btn ok col" onclick="App.guardarProducto('${p.id}')">Guardar</button><button class="btn sec col" onclick="App.cerrarModal()">Cancelar</button></div>`);
    $('#pPl').value = ['FARMACIA', 'BODEGA'].includes(p.planilla) ? p.planilla : 'FARMACIA'; $('#pRol').value = p.rol_mapeo || 'PRINCIPAL'; filasPlanilla(p.fila);
    if (id && p.tiene_foto) api('foto', { producto_id: id }, { silencioso: true }).then(r => { const el = $('#pFoto'); if (el && r.data) el.innerHTML = `<img class="foto" src="${r.data}" alt="">`; }).catch(() => {});
  }
  function filasPlanilla(sel) {
    const pl = $('#pPl').value, s = $('#pFi');
    const l = S.admin.filas.filter(f => f.planilla === pl);
    s.innerHTML = l.map(f => `<option value="${f.fila}">Fila ${f.fila} · ${esc(f.seccion ? f.seccion + ' · ' : '')}${esc(f.producto_planilla)} (${esc(f.unidad_planilla)})</option>`).join('');
    if (sel) s.value = sel;
  }
  async function guardarProducto(id) {
    const d = { id, nombre_avis: $('#pN').value, codigo_avis: $('#pC').value, categoria: $('#pCat').value, planilla: $('#pPl').value, fila: $('#pFi').value,
      rol_mapeo: $('#pRol').value, factor: $('#pFa').value, visible: $('#pVi').checked, nota: $('#pNo').value };
    await intentar(async () => { await api('guardarProducto', d); cerrarModal(); toast('Producto guardado.'); S.catTs = 0; vCatAdmin(true); });
  }
  async function subirFoto(id, file, desdeLista) {
    if (!file) return;
    await intentar(async () => {
      const data = await reducirImagen(file);
      await api('subirFoto', { producto_id: id, data });
      S.fotos[id] = data; LS.set('foto_' + id, data); S.catTs = 0;
      const p = S.admin.productos.find(x => x.id === id); if (p) p.tiene_foto = true;
      toast('Foto guardada.'); if (desdeLista) pintarCatAdmin(); else editarProducto(id);
    });
  }

  /* ---- Importar fotos desde las planillas Excel con imágenes ---- */
  const HOJA_PLANILLA = { 'ABASTECIMIENTO': 'FARMACIA', 'PASTA, CEPILLO Y DEDAL': 'BODEGA' };
  function cargarJSZip() {
    if (window.JSZip) return Promise.resolve();
    return cargarLib('jszip.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', 'el lector de imágenes de Excel');
  }
  async function imagenesDeXlsx(file) {
    const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const zip = await JSZip.loadAsync(file);
    const texto = p => zip.file(p) ? zip.file(p).async('string').then(t => t.replace(/^\uFEFF/, '').trim()) : Promise.resolve(null);
    const xml = s => new DOMParser().parseFromString(s, 'application/xml');
    const ruta = (dir, t) => { if (t.startsWith('/')) return t.slice(1); const partes = (dir + '/' + t).split('/'), out = [];
      partes.forEach(x => { if (x === '..') out.pop(); else if (x && x !== '.') out.push(x); }); return out.join('/'); };
    const rels = async p => { const dir = p.slice(0, p.lastIndexOf('/')), s_ = await texto(dir + '/_rels/' + p.slice(p.lastIndexOf('/') + 1) + '.rels'), m = {};
      if (s_) [...xml(s_).getElementsByTagNameNS('*', 'Relationship')].forEach(r => m[r.getAttribute('Id')] = ruta(dir, r.getAttribute('Target'))); return m; };
    const wbTxt = await texto('xl/workbook.xml'); if (!wbTxt) throw new Error(file.name + ' no es un archivo Excel válido.');
    const wbRels = await rels('xl/workbook.xml'), res = [];
    for (const sh of [...xml(wbTxt).getElementsByTagNameNS('*', 'sheet')]) {
      const planilla = HOJA_PLANILLA[(sh.getAttribute('name') || '').trim()]; if (!planilla) continue;
      const sp = wbRels[sh.getAttributeNS(NS_R, 'id') || sh.getAttribute('r:id')]; if (!sp) continue;
      const dp = Object.values(await rels(sp)).find(t => /drawings\/[^/]+\.xml$/.test(t)); if (!dp) continue;
      const dRels = await rels(dp), dXml = xml(await texto(dp));
      for (const anc of [...dXml.documentElement.children]) {
        const from = [...anc.children].find(c => c.localName === 'from'); if (!from) continue;
        const fila = Number([...from.children].find(c => c.localName === 'row').textContent) + 1;
        const blip = anc.getElementsByTagNameNS('*', 'blip')[0]; if (!blip) continue;
        const media = dRels[blip.getAttributeNS(NS_R, 'embed') || blip.getAttribute('r:embed')]; if (!media || !zip.file(media)) continue;
        res.push({ planilla, fila, media, archivo: file.name, blob: await zip.file(media).async('blob') });
      }
    }
    return res;
  }
  /* ---- Clasificación (categoría y visibilidad) por Excel ---- */
  // Librerías: primero la copia incluida en la app (carpeta lib del sitio); si no está, el CDN público como respaldo.
  function cargarScript(src) {
    return new Promise((ok, mal) => { const sc = document.createElement('script'); sc.src = src; sc.onload = ok; sc.onerror = () => { sc.remove(); mal(); }; document.head.appendChild(sc); });
  }
  async function cargarLib(archivo, cdn, nombre) {
    try { await cargarScript('lib/' + archivo); }
    catch (e) { try { await cargarScript(cdn); } catch (e2) { throw new Error('No se pudo cargar ' + nombre + '. Verifique que la carpeta lib esté subida a GitHub y recargue la app.'); } }
  }
  function cargarXLSX() {
    if (window.XLSX) return Promise.resolve();
    return cargarLib('xlsx.full.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', 'el lector de Excel');
  }
  async function cargarPDF() {
    if (!(window.jspdf && window.jspdf.jsPDF)) await cargarLib('jspdf.umd.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.2/jspdf.umd.min.js', 'el generador de PDF');
    if (!window.jspdf.jsPDF.API.autoTable) await cargarLib('jspdf.plugin.autotable.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js', 'el generador de PDF');
  }
  const etiquetaPlanilla = p => p.planilla === 'FARMACIA' ? 'Farmacia fila ' + p.fila : (p.planilla === 'BODEGA' ? 'Bodega Central fila ' + p.fila : 'Sin planilla');
  async function descargarClasificacion() {
    await intentar(async () => {
      await cargarXLSX();
      const l = [...S.admin.productos].sort((a, b) => (b.visible - a.visible) || a.categoria.localeCompare(b.categoria) || a.nombre_avis.localeCompare(b.nombre_avis));
      const filas = [['ID', 'Producto (nombre AVIS)', 'Planilla de pedido', 'Categoría actual', 'Categoría', 'Visible para TONS', 'Visible actual']]
        .concat(l.map(p => [p.id, p.nombre_avis, etiquetaPlanilla(p), p.categoria, p.categoria, p.visible ? 'SI' : 'NO', p.visible ? 'SI' : 'NO']));
      const wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(filas);
      ws['!cols'] = [{ wch: 9 }, { wch: 58 }, { wch: 22 }, { wch: 28 }, { wch: 30 }, { wch: 14 }, { wch: 12 }];
      ws['!autofilter'] = { ref: 'A1:G' + filas.length };
      XLSX.utils.book_append_sheet(wb, ws, 'Clasificación');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Categoría']].concat([...new Set(l.map(p => p.categoria))].sort().map(c => [c]))), 'Categorías');
      XLSX.writeFile(wb, 'CLASIFICACION_PRODUCTOS_APP.xlsx');
    });
  }
  function importarClasifForm() {
    modal(`<h2>Importar clasificación</h2>
      <p class="muted">Suba el Excel de clasificación corregido. Se leen las columnas <b>ID</b>, <b>Categoría</b> y <b>Visible para TONS</b>; los demás datos no se modifican.</p>
      <input type="file" id="clArch" accept=".xlsx,.xls,.csv"><div id="clRes"></div>
      <div class="fila" style="margin-top:10px"><button class="btn col" onclick="App.leerClasificacion()">Revisar cambios</button><button class="btn sec col" onclick="App.cerrarModal()">Cerrar</button></div>`);
  }
  const sinTilde = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  async function leerClasificacion() {
    const f = $('#clArch').files[0]; if (!f) return toast('Seleccione el Excel corregido.', true);
    const out = $('#clRes'); out.innerHTML = '<p class="muted">Leyendo…</p>';
    await intentar(async () => {
      await cargarXLSX();
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      let filas = null, cab = null, iH = -1;
      for (const n of [wb.SheetNames.find(x => sinTilde(x) === 'clasificacion')].concat(wb.SheetNames).filter(Boolean)) {
        const a = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
        iH = a.findIndex(r => r.map(sinTilde).includes('id') && r.map(sinTilde).includes('categoria'));
        if (iH >= 0) { filas = a; cab = a[iH].map(sinTilde); break; }
      }
      if (!filas) { out.innerHTML = '<p class="estado e-rojo">No se encontró una hoja con las columnas "ID" y "Categoría".</p>'; return; }
      const cId = cab.indexOf('id'), cCat = cab.indexOf('categoria'), cVis = cab.findIndex(h => h.startsWith('visible para'));
      const porId = {}; S.admin.productos.forEach(p => porId[p.id] = p);
      const cambios = [], noExiste = [], visInvalido = [];
      filas.slice(iH + 1).forEach((r, k) => {
        const id = String(r[cId] || '').trim(); if (!id) return;
        const p = porId[id]; if (!p) { noExiste.push(id); return; }
        const cat = String(r[cCat] || '').replace(/\s+/g, ' ').trim();
        let vis; if (cVis >= 0) { const v = sinTilde(r[cVis]); if (v === 'si' || v === 's') vis = true; else if (v === 'no' || v === 'n') vis = false; else if (v) visInvalido.push(id + ' (fila ' + (iH + k + 2) + ')'); }
        const ch = {}; if (cat && cat !== p.categoria) ch.categoria = cat; if (vis !== undefined && vis !== p.visible) ch.visible = vis;
        if (Object.keys(ch).length) cambios.push(Object.assign({ id, nombre: p.nombre_avis, antes: p.categoria, visAntes: p.visible }, ch));
      });
      S.clasifCambios = cambios;
      const nCat = cambios.filter(c => c.categoria).length, nVis = cambios.filter(c => c.visible !== undefined).length;
      const nuevas = [...new Set(cambios.map(c => c.categoria).filter(c => c && !S.admin.productos.some(p => p.categoria === c)))];
      out.innerHTML = `<div class="kpis" style="margin-top:10px"><div class="kpi"><b>${nCat}</b><span>cambios de categoría</span></div><div class="kpi"><b>${nVis}</b><span>cambios de visibilidad</span></div></div>
        ${nuevas.length ? `<p>Categorías nuevas: ${nuevas.map(c => `<span class="estado e-azul">${esc(c)}</span>`).join(' ')}</p>` : ''}
        ${noExiste.length ? `<p class="estado e-amarillo">${noExiste.length} ID no existen en el catálogo y se omiten: ${noExiste.slice(0, 15).map(esc).join(', ')}</p>` : ''}
        ${visInvalido.length ? `<p class="estado e-amarillo">Valor de "Visible para TONS" no reconocido (use SI o NO): ${visInvalido.slice(0, 10).map(esc).join(', ')}</p>` : ''}
        ${cambios.length ? `<div class="tabla-wrap" style="max-height:300px;margin-top:8px"><table><thead><tr><th>Producto</th><th>Categoría</th><th>Visible</th></tr></thead><tbody>
          ${cambios.map(c => `<tr><td class="pequeno">${esc(c.nombre)}</td><td class="pequeno">${c.categoria ? esc(c.antes) + ' → <b>' + esc(c.categoria) + '</b>' : '<span class="muted">sin cambio</span>'}</td><td class="pequeno">${c.visible !== undefined ? (c.visAntes ? 'SI' : 'NO') + ' → <b>' + (c.visible ? 'SI' : 'NO') + '</b>' : ''}</td></tr>`).join('')}</tbody></table></div>
          <p><button class="btn ok bloque" onclick="App.aplicarClasificacion()">Aplicar ${cambios.length} cambios</button></p>` : '<p class="estado e-verde">No hay diferencias con el catálogo actual.</p>'}`;
    });
  }
  async function aplicarClasificacion() {
    const items = (S.clasifCambios || []).map(c => ({ id: c.id, categoria: c.categoria, visible: c.visible }));
    await intentar(async () => {
      const r = await api('actualizarClasificacion', { items });
      cerrarModal(); toast(r.cambios + ' productos actualizados.'); S.catTs = 0; S.clasifCambios = null; vCatAdmin(true);
    });
  }

  const sinPlanilla = () => (S.admin ? S.admin.productos : []).filter(p => !['FARMACIA', 'BODEGA'].includes(p.planilla) || p.fila === '' || !S.admin.filas.some(f => f.planilla === p.planilla && f.fila === Number(p.fila)));
  function depurarCatalogoForm() {
    const l = sinPlanilla();
    modal(`<h2>Quitar productos sin planilla</h2><p>Se quitarán del catálogo <b>${l.length}</b> productos de AVIS que no tienen fila en la planilla de Farmacia / Droguería ni en la de Bodega Central, junto con sus fotos.</p>
      <div class="tabla-wrap" style="max-height:260px"><p class="muted pequeno" style="margin:6px">${l.map(p => esc(p.nombre_avis) + (p.visible ? ' <span class="estado e-verde">visible</span>' : '')).join('<br>')}</p></div>
      <p class="muted pequeno">Las solicitudes ya registradas conservan el nombre del producto. Si más adelante se necesita alguno, se agrega en Catálogo → + Nuevo con su planilla y fila.</p>
      <label>Para confirmar, escriba <b>BORRAR</b></label><input id="dcConf" autocomplete="off">
      <div class="fila" style="margin-top:12px"><button class="btn peligro col" onclick="App.depurarCatalogo()">Quitar ${l.length} productos</button><button class="btn sec col" onclick="App.cerrarModal()">Cancelar</button></div>`);
  }
  async function depurarCatalogo() {
    if ($('#dcConf').value.trim().toUpperCase() !== 'BORRAR') return toast('Escriba BORRAR para confirmar.', true);
    await intentar(async () => {
      const r = await api('depurarCatalogo', { confirmacion: 'BORRAR' });
      S.catTs = 0; cerrarModal(); toast(r.eliminados + ' productos quitados del catálogo.'); vCatAdmin(true);
    });
  }
  function borrarFotosForm() {
    const n = S.admin.productos.filter(p => p.tiene_foto).length;
    modal(`<h2>Borrar todas las fotos</h2><p>Se borrarán las fotos de <b>${n}</b> productos. Esta acción no se puede deshacer; luego podrá subir fotos nuevas con la cámara o importarlas otra vez.</p>
      <label>Para confirmar, escriba <b>BORRAR</b></label><input id="bfConf" autocomplete="off">
      <div class="fila" style="margin-top:12px"><button class="btn peligro col" onclick="App.borrarFotos()">Borrar ${n} fotos</button><button class="btn sec col" onclick="App.cerrarModal()">Cancelar</button></div>`);
  }
  async function borrarFotos() {
    const conf = $('#bfConf').value.trim().toUpperCase();
    if (conf !== 'BORRAR') return toast('Escriba BORRAR para confirmar.', true);
    await intentar(async () => {
      const r = await api('borrarFotos', { confirmacion: 'BORRAR' });
      try { Object.keys(localStorage).filter(k => k.startsWith('pd_foto_')).forEach(k => localStorage.removeItem(k)); } catch (e) {}
      S.fotos = {}; S.catTs = 0; cerrarModal(); toast(r.borradas + ' fotos borradas.'); vCatAdmin(true);
    });
  }

  function importarFotosForm() {
    modal(`<h2>Importar fotos desde planilla</h2>
      <p class="muted">Seleccione las planillas oficiales con imágenes (Farmacia y/o Bodega Central). Cada imagen se asigna a los productos AVIS de su fila.</p>
      <input type="file" id="ifArch" accept=".xlsx" multiple>
      <label class="check"><input type="checkbox" id="ifReemp"> Reemplazar también las fotos que ya existen</label>
      <div id="ifRes"></div>
      <div class="fila" style="margin-top:10px"><button class="btn col" id="ifLeer" onclick="App.leerFotosPlanilla()">Leer planillas</button><button class="btn sec col" onclick="App.cerrarModal()">Cerrar</button></div>`);
  }
  async function leerFotosPlanilla() {
    const archivos = [...$('#ifArch').files]; if (!archivos.length) return toast('Seleccione al menos una planilla.', true);
    const reemp = $('#ifReemp').checked, out = $('#ifRes');
    out.innerHTML = '<p class="muted">Leyendo planillas…</p>';
    await intentar(async () => {
      await cargarJSZip();
      let imgs = [];
      for (const f of archivos) imgs = imgs.concat(await imagenesDeXlsx(f));
      if (!imgs.length) { out.innerHTML = '<p class="estado e-amarillo">No se encontraron imágenes en las hojas ABASTECIMIENTO o "PASTA, CEPILLO Y DEDAL".</p>'; return; }
      const porFila = {}; S.admin.productos.forEach(p => { if (p.planilla !== 'NINGUNA') (porFila[p.planilla + '|' + p.fila] = porFila[p.planilla + '|' + p.fila] || []).push(p); });
      const tareas = [], sinProd = [], conFoto = [];
      imgs.forEach(im => {
        const ps = porFila[im.planilla + '|' + im.fila];
        if (!ps) { const f = S.admin.filas.find(x => x.planilla === im.planilla && x.fila === im.fila); if (f) sinProd.push(f.producto_planilla); return; }
        ps.forEach(p => { if (p.tiene_foto && !reemp) conFoto.push(p.nombre_avis); else tareas.push({ p, im }); });
      });
      S.importFotos = tareas;
      const pl = [...new Set(imgs.map(i => i.planilla))].map(x => x === 'FARMACIA' ? 'Farmacia' : 'Bodega Central').join(' y ');
      out.innerHTML = `<div class="kpis" style="margin-top:10px"><div class="kpi"><b>${imgs.length}</b><span>imágenes en ${pl}</span></div><div class="kpi"><b>${tareas.length}</b><span>productos AVIS recibirán foto</span></div><div class="kpi"><b>${conFoto.length}</b><span>ya tienen foto (se mantienen)</span></div></div>
        ${sinProd.length ? `<p class="muted pequeno">Filas con imagen sin producto AVIS asociado (se omiten): ${sinProd.map(esc).join(' · ')}</p>` : ''}
        ${tareas.length ? `<p><button class="btn ok bloque" onclick="App.cargarFotosPlanilla()">Cargar ${tareas.length} fotos</button></p><div id="ifProg"></div>` : ''}`;
    });
  }
  async function cargarFotosPlanilla() {
    const tareas = S.importFotos || [], prog = $('#ifProg'), btn = document.querySelector('[onclick="App.cargarFotosPlanilla()"]');
    if (btn) btn.disabled = true;
    const cache = {}, errores = []; let hechos = 0;
    const paso = t => { if (prog) prog.innerHTML = `<p>${t}</p><div style="height:8px;background:var(--azul-claro);border-radius:6px"><div style="height:8px;width:${Math.round(hechos * 100 / tareas.length)}%;background:var(--verde);border-radius:6px"></div></div>`; };
    for (let i = 0; i < tareas.length; i += 10) {
      const lote = [];
      for (const t of tareas.slice(i, i + 10)) {
        const k = t.im.archivo + '|' + t.im.media;
        try { if (!cache[k]) cache[k] = await reducirImagen(t.im.blob); lote.push({ producto_id: t.p.id, data: cache[k] }); }
        catch (e) { errores.push(t.p.nombre_avis + ': formato de imagen no compatible'); }
      }
      paso(`Subiendo fotos… ${hechos} de ${tareas.length}`);
      if (lote.length) {
        try { const r = await api('subirFotosLote', { fotos: lote }, { silencioso: true }); errores.push(...r.errores);
          lote.forEach(x => { const p = S.admin.productos.find(y => y.id === x.producto_id); if (p) p.tiene_foto = true; LS.set('foto_' + x.producto_id, x.data); S.fotos[x.producto_id] = x.data; }); }
        catch (e) { if (e.message === '_sesion') return; errores.push('Lote ' + (i / 10 + 1) + ': ' + e.message); }
      }
      hechos = Math.min(tareas.length, i + 10);
    }
    paso(`Listo: ${hechos - errores.length} fotos cargadas.`);
    if (errores.length && prog) prog.insertAdjacentHTML('beforeend', `<p class="estado e-amarillo">${errores.length} con problema</p><p class="muted pequeno">${errores.map(esc).join('<br>')}</p>`);
    S.catTs = 0; S.importFotos = null; pintarCatAdmin();
  }
  async function quitarFoto(id) { await intentar(async () => { await api('quitarFoto', { producto_id: id }); LS.del('foto_' + id); delete S.fotos[id]; const p = S.admin.productos.find(x => x.id === id); if (p) p.tiene_foto = false; S.catTs = 0; editarProducto(id); }); }

  /* ================= ADMIN: usuarios ================= */
  const VIG = { INDEFINIDO: ['e-verde', 'Indefinido'], VIGENTE: ['e-verde', 'Vigente'], POR_VENCER: ['e-amarillo', 'Por vencer'], VENCIDO: ['e-rojo', 'Vencido'], INACTIVO: ['e-gris', 'Inactivo'] };
  async function vUsuarios() {
    V('<div class="vacio"><div class="spinner"></div></div>');
    await intentar(async () => {
      const ru = await api('usuarios', {}, { silencioso: true }); S.usuarios = ru.usuarios; S.permisosNombres = ru.permisos; S.totalSolicitudes = ru.total_solicitudes;
      if (S.vista !== 'usuarios') return; pintarUsuarios();
    });
  }
  function pintarUsuarios() {
    const f = S.filtro.usu || 'TODOS';
    const l = S.usuarios.filter(u => f === 'TODOS' || u.vigencia === f || (f === 'VIGENTE' && u.vigencia === 'INDEFINIDO'));
    const cnt = k => S.usuarios.filter(u => u.vigencia === k).length;
    V(`<div class="fila entre" style="margin-bottom:8px"><div class="chips">${[['TODOS', 'Todos (' + S.usuarios.length + ')'], ['VIGENTE', 'Vigentes'], ['POR_VENCER', 'Por vencer (' + cnt('POR_VENCER') + ')'], ['VENCIDO', 'Vencidos (' + cnt('VENCIDO') + ')'], ['INACTIVO', 'Inactivos']].map(x =>
      `<button class="chip ${f === x[0] ? 'activo' : ''}" onclick="App.filtrar('usu','${x[0]}')">${x[1]}</button>`).join('')}</div><button class="btn chico" onclick="App.editarUsuario('')">+ Nuevo usuario</button></div>
      ${l.map(u => `<div class="tarjeta" onclick="App.editarUsuario('${u.id}')" style="cursor:pointer"><div class="fila entre"><b>${esc(u.nombre)}</b><span class="estado ${VIG[u.vigencia][0]}">${VIG[u.vigencia][1]}</span></div>
        <div class="muted">${esc(u.usuario)} · <b>${ROL_NOMBRE[u.rol] || u.rol}</b>${u.cargo ? ' · ' + esc(u.cargo) : ''} · ${esc(u.tipo_contrato)}${u.fecha_termino ? ' hasta ' + fecha(u.fecha_termino) + (u.dias_vigencia !== null && u.dias_vigencia >= 0 ? ' (' + u.dias_vigencia + ' días)' : '') : ''}</div>
        ${u.rol === 'BODEGA' ? `<div class="pequeno" style="margin-top:4px">${u.permisos.length ? u.permisos.map(p => `<span class="estado e-azul" style="margin:2px 4px 0 0">${esc((S.permisosNombres || {})[p] || p)}</span>`).join('') : '<span class="estado e-gris">Sin permisos activos</span>'}</div>` : ''}
        <div class="muted pequeno">Último ingreso: ${u.ultimo_acceso ? fecha(u.ultimo_acceso, true) : 'nunca'}</div></div>`).join('') || '<div class="vacio">Sin usuarios en esta vista.</div>'}`);
  }
  function editarUsuario(id) {
    const u = id ? S.usuarios.find(x => x.id === id) : { id: '', usuario: '', nombre: '', rut: '', cargo: 'TONS', rol: 'USUARIO', correo: '', tipo_contrato: 'Plazo fijo', fecha_inicio: hoyISO(), fecha_termino: new Date().getFullYear() + '-12-31', activo: 'SI' };
    modal(`<h2>${id ? 'Editar usuario' : 'Nuevo usuario'}</h2>
      <label>Nombre completo</label><input id="uN" value="${esc(u.nombre)}">
      <div class="fila"><div class="col"><label>Usuario (para ingresar)</label><input id="uU" value="${esc(u.usuario)}" autocapitalize="none" placeholder="ej: carmijo"></div><div class="col"><label>RUT</label><input id="uR" value="${esc(u.rut)}"></div></div>
      <div class="fila"><div class="col"><label>Cargo</label><input id="uC" value="${esc(u.cargo)}" list="lcargos"><datalist id="lcargos"><option>TONS</option><option>Odontólogo/a</option><option>Encargada de bodega</option><option>Encargado de programa</option></datalist></div>
        <div class="col"><label>Perfil</label><select id="uRol" onchange="App.tipoContrato()"><option value="USUARIO">Usuario (solicita insumos)</option><option value="BODEGA">Encargada de bodega</option>${u.id && u.id === S.usuario.id ? '<option value="ADMIN">Administrador</option>' : ''}</select></div></div>
      <div id="uPermBox" class="tarjeta" style="background:var(--azul-claro);box-shadow:none;margin-top:10px"><b>Permisos de la encargada de bodega</b>
        <p class="muted pequeno" style="margin:4px 0">Perfil habitual: solicitar insumos, ver y atender solicitudes, y consolidación solo de la App. Eliminar solicitudes o usuarios es siempre del administrador.</p>
        ${Object.entries(S.permisosNombres || {}).map(([k, v]) => `<label class="check"><input type="checkbox" class="uPerm" value="${k}" ${(u.permisos || []).includes(k) && u.rol === 'BODEGA' ? 'checked' : ''}> ${esc(v)}</label>`).join('')}</div>
      <label>Correo (opcional)</label><input id="uE" type="email" value="${esc(u.correo)}">
      <div class="fila"><div class="col"><label>Tipo de contrato</label><select id="uT" onchange="App.tipoContrato()"><option>Indefinido</option><option>Plazo fijo</option><option>Reemplazo</option><option>Suplencia</option><option>Honorario</option></select></div>
        <div class="col"><label>Inicio</label><input id="uI" type="date" value="${esc(u.fecha_inicio)}"></div><div class="col" id="uFinBox"><label>Término de vigencia</label><input id="uF" type="date" value="${esc(u.fecha_termino)}"></div></div>
      <p class="muted pequeno">Al llegar la fecha de término, el acceso se bloquea automáticamente. Los administradores reciben aviso por correo antes del vencimiento.</p>
      <label class="check"><input type="checkbox" id="uA" ${u.activo === 'SI' ? 'checked' : ''}> Usuario activo</label>
      <div class="fila" style="margin-top:10px"><button class="btn ok col" onclick="App.guardarUsuario('${u.id}')">Guardar</button>${id ? `<button class="btn sec col" onclick="App.resetClave('${u.id}')">Restablecer clave</button>` : ''}</div>
      ${id && u.rol !== 'ADMIN' ? `<p><button class="btn peligro bloque" onclick="App.eliminarUsuarioForm('${u.id}')">🗑 Eliminar usuario</button></p>` : ''}
      <p><button class="btn sec bloque" onclick="App.cerrarModal()">Cancelar</button></p>`);
    $('#uRol').value = u.rol; $('#uT').value = u.tipo_contrato || 'Indefinido'; tipoContrato();
  }
  function tipoContrato() {
    $('#uFinBox').style.display = $('#uT').value === 'Indefinido' ? 'none' : ''; const pb = $('#uPermBox'); if (!pb) return;
    const bod = $('#uRol').value === 'BODEGA'; pb.style.display = bod ? '' : 'none';
    // al elegir "Encargada de bodega" sin permisos marcados, se proponen los del perfil habitual
    if (bod && !document.querySelector('.uPerm:checked')) ['PEDIR', 'SOLICITUDES', 'CONSOLIDADO'].forEach(p => { const x = document.querySelector('.uPerm[value="' + p + '"]'); if (x) x.checked = true; });
  }
  async function guardarUsuario(id) {
    const d = { id, nombre: $('#uN').value, usuario: $('#uU').value, rut: $('#uR').value, cargo: $('#uC').value, rol: $('#uRol').value, correo: $('#uE').value,
      tipo_contrato: $('#uT').value, fecha_inicio: $('#uI').value, fecha_termino: $('#uF').value, activo: $('#uA').checked ? 'SI' : 'NO',
      permisos: [...document.querySelectorAll('.uPerm:checked')].map(x => x.value) };
    await intentar(async () => {
      const r = await api('guardarUsuario', d);
      if (r.clave_temporal) modal(claveTemporalHtml(d.nombre, d.usuario, r.clave_temporal)); else { cerrarModal(); toast('Usuario guardado.'); }
      vUsuarios();
    });
  }
  function claveTemporalHtml(nombre, usuario, clave) {
    return `<h2>Acceso creado</h2><p>Entregue estos datos a <b>${esc(nombre)}</b>. Al ingresar se le pedirá crear su propia clave.</p>
      <div class="tarjeta" style="background:var(--azul-claro)"><p>Usuario: <b>${esc(usuario)}</b><br>Clave temporal: <b style="font-size:20px;letter-spacing:.05em">${esc(clave)}</b></p></div>
      <p><button class="btn bloque" onclick="App.cerrarModal()">Listo</button></p>`;
  }
  function eliminarUsuarioForm(id) {
    const u = S.usuarios.find(x => x.id === id);
    modal(`<h2>Eliminar usuario</h2><p>Se eliminará a <b>${esc(u.nombre)}</b> (${esc(u.usuario)}). Ya no podrá ingresar.</p>
      <p class="muted pequeno">Si la persona solo terminó su contrato, es preferible desmarcar "Usuario activo" o dejar su fecha de término: así se conserva su historial.</p>
      ${u.n_solicitudes ? `<label class="check"><input type="checkbox" id="euSol"> <span>Borrar también sus <b>${u.n_solicitudes}</b> solicitudes (recomendado para usuarios de prueba)</span></label>` : ''}
      <label>Para confirmar, escriba <b>BORRAR</b></label><input id="euConf" autocomplete="off">
      <div class="fila" style="margin-top:12px"><button class="btn peligro col" onclick="App.eliminarUsuario('${id}')">Eliminar</button><button class="btn sec col" onclick="App.cerrarModal()">Cancelar</button></div>`);
  }
  async function eliminarUsuario(id) {
    if ($('#euConf').value.trim().toUpperCase() !== 'BORRAR') return toast('Escriba BORRAR para confirmar.', true);
    await intentar(async () => {
      const r = await api('eliminarUsuario', { id, borrar_solicitudes: !!($('#euSol') && $('#euSol').checked) });
      cerrarModal(); toast('Usuario ' + r.eliminado + ' eliminado' + (r.solicitudes_eliminadas ? ' junto con ' + r.solicitudes_eliminadas + ' solicitudes.' : '.')); vUsuarios();
    });
  }
  async function resetClave(id) {
    const u = S.usuarios.find(x => x.id === id);
    if (!confirm('¿Generar una clave temporal nueva para ' + u.nombre + '?')) return;
    await intentar(async () => { const r = await api('resetClave', { id }); modal(claveTemporalHtml(u.nombre, u.usuario, r.clave_temporal)); });
  }

  /* ================= ADMIN: configuración y menú ================= */
  function vMas() {
    const c = (v, t, d) => `<div class="tarjeta" style="cursor:pointer" onclick="App.ir('${v}')"><h2>${t}</h2><p class="muted">${d}</p></div>`;
    const enNav = navItems().map(n => n[0]);
    V([puede('PEDIR') && !enNav.includes('catalogo') ? c('catalogo', '🦷 Solicitar insumos', 'Pedir a bodega dental como cualquier funcionario.') : '',
      puede('PEDIR') ? c('mis', '📋 Mis pedidos', 'Estado de mis solicitudes.') : '',
      puede('PLAZOS') ? c('plazos', '⏰ Plazos de pedido', 'Fechas y horas límite para que las TONS soliciten.') : '',
      puede('REPORTES') ? c('reportes', '📈 Consumo y cumplimiento', 'Quién pide en plazo, qué se consume y por box.') : '',
      puede('REPORTES') ? c('desempeno', '📋 Desempeño en pedidos', 'Respaldo para calificaciones: plazos, uso de recursos y regularidad de cada funcionario/a.') : '',
      puede('SOLICITUDES') ? c('guias', '📄 Guías de despacho AVIS', 'Cargar las guías de AVIS para rebajar las solicitudes, ver lo que no se despachó y los cambios de producto.') : '',
      puede('SOLICITUDES') ? c('preparar', '🖨 Preparación semanal', 'Lista de la semana por box, turno y programa para preparar en bodega, imprimir y marcar como entregado.') : '',
      puede('CORTE') ? c('calendario', '📅 Calendario de abastecimiento', 'Fechas de pedido central y repaso, productos esenciales del repaso y avisos.') : '',
      (puede('REPORTES') || puede('CORTE') || puede('CONSOLIDADO')) && !navItems().some(n => n[0] === 'consolidado') ? c('consolidado', '📋 Consolidación solo de la App', 'Lo solicitado y entregado por la app (sin AVIS), en el orden de las planillas oficiales, para descargar.') : '',
      esAdmin() ? c('usuarios', '👥 Usuarios y permisos', 'Accesos, vigencia de contratos, permisos de la encargada de bodega.') : '',
      esAdmin() ? c('config', '⚙️ Configuración', 'Correos de Droguería y Bodega Central, % de seguridad, modo de plazos.') : '',
      c('perfil', '👤 Mi perfil', 'Cambiar clave, instalar la app, cerrar sesión.')].join('') + `<p class="muted pequeno" style="text-align:center">Versión de la app ${APP_VERSION}</p>`);
  }

  /* ================= Plazos de pedido ================= */
  const dtLocal = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + 'T' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  async function vPlazos() {
    V('<div class="vacio"><div class="spinner"></div></div>');
    await intentar(async () => { S.plazos = await api('plazos', {}, { silencioso: true }); if (S.vista === 'plazos') pintarPlazos(); });
  }
  function pintarPlazos() {
    const d = S.plazos, hoy = new Date();
    const lun = new Date(hoy); lun.setDate(hoy.getDate() + ((8 - hoy.getDay()) % 7 || 7)); lun.setHours(8, 0, 0, 0);
    const mar = new Date(lun); mar.setDate(lun.getDate() + 1); mar.setHours(12, 0, 0, 0);
    const COL = { ABIERTO: 'e-verde', PROXIMO: 'e-azul', CERRADO: 'e-gris', INACTIVO: 'e-gris' };
    V(`<div class="tarjeta"><h2>Nuevo plazo de pedido</h2>
      <p class="muted">Las solicitudes hechas entre la apertura y la fecha/hora límite quedan <b>en plazo</b>; las demás, <b>fuera de plazo</b>. Modo actual: <b>${d.modo === 'BLOQUEAR' ? 'bloquear (solo urgentes con motivo)' : 'marcar (se aceptan y quedan registradas)'}</b>${esAdmin() ? ' — se cambia en Configuración' : ''}.</p>
      <label>Nombre</label><input id="plN" placeholder="Ej: Pedido semanal">
      <div class="fila"><div class="col"><label>Apertura (fecha y hora)</label><input type="datetime-local" id="plA" value="${dtLocal(lun)}"></div>
      <div class="col"><label>Fecha y hora límite</label><input type="datetime-local" id="plC" value="${dtLocal(mar)}"></div></div>
      <label>Repetir las semanas siguientes (misma hora)</label><input type="number" id="plR" min="0" max="26" value="0">
      <p class="muted pequeno">Ej.: apertura lunes 08:00, límite martes 12:00 y repetir 7 → quedan programados los próximos 2 meses.</p>
      <p><button class="btn" onclick="App.guardarPlazo()">Crear plazo</button></p></div>
      <div class="tarjeta"><h2>Plazos</h2>${d.plazos.length ? d.plazos.map(p => `<div class="item-sol"><span><b>${esc(p.nombre)}</b> <span class="estado ${COL[p.estado]}">${p.estado === 'PROXIMO' ? 'Próximo' : p.estado.charAt(0) + p.estado.slice(1).toLowerCase()}</span><br>
        <span class="muted pequeno">${dia(p.apertura)}${fecha(p.apertura, true)} → ${dia(p.cierre)}${fecha(p.cierre, true)} · ${p.solicitudes} solicitud${p.solicitudes === 1 ? '' : 'es'}${p.personas.length ? ' (' + p.personas.map(esc).join(', ') + ')' : ''}</span></span>
        <span>${p.estado !== 'CERRADO' && p.activo ? `<button class="btn sec chico" onclick="App.editarPlazo('${p.id}')">Editar</button> ` : ''}${p.activo ? `<button class="btn peligro chico" onclick="App.eliminarPlazo('${p.id}')">Quitar</button>` : ''}</span></div>`).join('') : '<p class="muted">Aún no hay plazos: mientras no existan, las solicitudes no se controlan.</p>'}</div>`);
  }
  async function guardarPlazo(id) {
    const d = id ? { id, nombre: $('#epN').value, apertura: $('#epA').value, cierre: $('#epC').value } : { nombre: $('#plN').value, apertura: $('#plA').value, cierre: $('#plC').value, repetir_semanas: $('#plR').value };
    await intentar(async () => { S.plazos = await api('guardarPlazo', d); cerrarModal(); toast('Plazo guardado.'); S.inicio = null; cargarInicio(); pintarPlazos(); });
  }
  function editarPlazo(id) {
    const p = S.plazos.plazos.find(x => x.id === id);
    modal(`<h2>Editar plazo</h2><label>Nombre</label><input id="epN" value="${esc(p.nombre)}">
      <label>Apertura</label><input type="datetime-local" id="epA" value="${p.apertura.slice(0, 16)}"><label>Fecha y hora límite</label><input type="datetime-local" id="epC" value="${p.cierre.slice(0, 16)}">
      <div class="fila" style="margin-top:12px"><button class="btn ok col" onclick="App.guardarPlazo('${id}')">Guardar</button><button class="btn sec col" onclick="App.cerrarModal()">Cancelar</button></div>`);
  }
  async function eliminarPlazo(id) { if (!confirm('¿Quitar este plazo? Si ya tiene solicitudes, se conserva en el historial como inactivo.')) return; await intentar(async () => { S.plazos = await api('eliminarPlazo', { id }); pintarPlazos(); }); }

  /* ================= Consolidado de lo solicitado y entregado (sin AVIS) ================= */
  function vConsolidado() {
    const h = new Date(), f = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    V(`<div class="tarjeta"><p class="muted">Suma de lo que las TONS solicitaron y bodega entregó por la app, ordenado como las planillas oficiales y en la unidad de cada planilla. No usa AVIS.</p>
      <div class="fila"><div class="col"><label>Desde</label><input type="date" id="coD" value="${S.coD || f(new Date(h.getFullYear(), h.getMonth(), 1))}"></div><div class="col"><label>Hasta</label><input type="date" id="coH" value="${S.coH || f(h)}"></div>
      <div style="align-self:flex-end"><button class="btn" onclick="App.cargarConsolidado()">Ver consolidación</button></div></div></div><div id="coOut"></div>`);
    cargarConsolidado();
  }
  async function cargarConsolidado() {
    S.coD = $('#coD').value; S.coH = $('#coH').value;
    $('#coOut').innerHTML = '<div class="vacio"><div class="spinner"></div></div>';
    await intentar(async () => { S.conso = await api('consolidado', { desde: S.coD, hasta: S.coH }, { silencioso: true }); pintarConsolidado(); });
  }
  function pintarConsolidado() {
    const c = S.conso, tab = S.filtro.coTab || 'FARMACIA', solo = S.filtro.coSolo !== false;
    const n = pl => c.items.filter(i => i.planilla === pl && (i.solicitado || i.entregado)).length;
    let filas = '', sec = null;
    if (tab !== 'OTROS') c.items.filter(i => i.planilla === tab).forEach(i => {
      if (tab === 'BODEGA' && i.seccion !== sec && (!solo || c.items.some(x => x.planilla === 'BODEGA' && x.seccion === i.seccion && (x.solicitado || x.entregado)))) { sec = i.seccion; filas += `<tr class="seccion"><td colspan="5">${esc(sec)}</td></tr>`; }
      if (solo && !i.solicitado && !i.entregado) return;
      const det = i.productos_avis.map(p => `${p.nombre}: solicitado ${p.solicitado}, entregado ${p.entregado}${p.factor !== 1 ? ' (÷' + p.factor + ')' : ''} · ${p.personas.join(', ')}`).join('\n');
      filas += `<tr><td title="${esc(det)}">${esc(i.producto_planilla)}</td><td>${esc(i.unidad)}</td><td class="num">${num(i.solicitado)}</td><td class="num"><b>${num(i.entregado)}</b></td><td class="num">${i.solicitudes || ''}</td></tr>`;
    });
    $('#coOut').innerHTML = `<div class="tarjeta"><div class="fila entre"><b>${c.total_solicitudes} solicitudes del ${fecha(c.desde)} al ${fecha(c.hasta)}</b>
        <span class="fila"><button class="btn sec chico" onclick="App.descargarConsolidado('FARMACIA')">⬇ Planilla oficial Farmacia</button><button class="btn sec chico" onclick="App.descargarConsolidado('BODEGA')">⬇ Planilla oficial Bodega Central</button><button class="btn sec chico" onclick="App.descargarConsolidadoDetalle()">⬇ Detalle (Excel)</button></span></div>
        <label class="check pequeno" style="margin:6px 0 0"><input type="checkbox" id="coBase" ${S.filtro.coBase === 'SOLICITADO' ? 'checked' : ''} onchange="App.filtrar('coBase', this.checked ? 'SOLICITADO' : 'ENTREGADO')"> <span>En la planilla oficial, poner como consumo lo <b>solicitado</b> (por defecto se pone lo <b>entregado</b>)</span></label></div>
      <div class="chips" style="margin-bottom:8px"><button class="chip ${tab === 'FARMACIA' ? 'activo' : ''}" onclick="App.filtrar('coTab','FARMACIA')">Farmacia / Droguería (${n('FARMACIA')})</button>
        <button class="chip ${tab === 'BODEGA' ? 'activo' : ''}" onclick="App.filtrar('coTab','BODEGA')">Bodega Central (${n('BODEGA')})</button>
        <button class="chip ${solo ? 'activo' : ''}" onclick="App.filtrar('coSolo', ${!solo})">Solo con movimiento</button></div>
      ${`<div class="tabla-wrap"><table><thead><tr><th>Producto (planilla oficial)</th><th>Unidad</th><th class="num">Solicitado</th><th class="num">Entregado</th><th class="num">N° solicitudes</th></tr></thead><tbody>${filas || '<tr><td colspan="5" class="muted">Sin movimiento en el período.</td></tr>'}</tbody></table></div>`}`;
  }
  function bajarB64(b64, nombre, tipo) {
    const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u], { type: tipo })); a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  }
  async function descargarConsolidado(pl) {
    await intentar(async () => {
      const r = await api('consolidadoPlanilla', { planilla: pl, desde: S.coD, hasta: S.coH, base: S.filtro.coBase || 'ENTREGADO' });
      bajarB64(r.xlsx, r.nombre + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      setTimeout(() => bajarB64(r.pdf, r.nombre + '.pdf', 'application/pdf'), 600);
      toast('Planilla descargada (Excel y PDF).');
    });
  }
  async function descargarConsolidadoDetalle() {
    await intentar(async () => {
      await cargarXLSX();
      const c = S.conso, wb = XLSX.utils.book_new();
      ['FARMACIA', 'BODEGA'].forEach(pl => {
        const filas = [['Sección', 'Producto (planilla oficial)', 'Unidad planilla', 'Solicitado', 'Entregado', 'N° solicitudes', 'Productos AVIS incluidos']]
          .concat(c.items.filter(i => i.planilla === pl && (i.solicitado || i.entregado)).map(i => [i.seccion, i.producto_planilla, i.unidad, i.solicitado, i.entregado, i.solicitudes, i.productos_avis.map(p => p.nombre).join(' | ')]));
        const ws = XLSX.utils.aoa_to_sheet(filas); ws['!cols'] = [{ wch: 18 }, { wch: 48 }, { wch: 12 }, { wch: 11 }, { wch: 11 }, { wch: 13 }, { wch: 60 }];
        XLSX.utils.book_append_sheet(wb, ws, pl === 'FARMACIA' ? 'Farmacia' : 'Bodega Central');
      });
      XLSX.writeFile(wb, 'CONSOLIDADO_APP_' + c.desde + '_al_' + c.hasta + '.xlsx');
    });
  }

  /* ================= Desempeño en pedidos (respaldo para calificaciones) ================= */
  const SEM_TXT = { VERDE: ['Cumple', 'e-verde', [30, 125, 69], [221, 243, 229]], AMARILLO: ['Cumple parcialmente', 'e-amarillo', [138, 98, 0], [255, 243, 204]], ROJO: ['No cumple', 'e-rojo', [180, 35, 24], [253, 227, 225]], GRIS: ['Sin datos', 'e-gris', [91, 107, 124], [238, 241, 245]] };
  const chipSem = (s, txt) => `<span class="estado ${SEM_TXT[s][1]}">${txt}</span>`;
  const pctTxt = p => p === null || p === undefined ? '—' : p + ' %';
  const decTxt = v => v === null || v === undefined ? '—' : String(v.toFixed ? v.toFixed(2) : v).replace('.', ',');
  const ddmm = ymd => { const m = String(ymd).match(/^\d{4}-(\d{2})-(\d{2})/); return m ? m[2] + '/' + m[1] : ymd; };
  const semRango = w => ddmm(w.semana) + '–' + ddmm(w.hasta);
  const ESTADO_SEM = { PEDIDO: ['Pidió', 'e-verde'], CUBIERTA: ['Cubierta por el pedido anterior', 'e-azul'], SIN: ['Sin pedido', 'e-rojo'], AUSENTE: ['Ausente', 'e-gris'], FUERA: ['No evaluada', 'e-gris'] };
  /** Textos de cada factor, los mismos en pantalla y en el PDF. */
  function textosDesempeno(p, R) {
    const I = p.indicaciones, U = p.uso, Rs = p.responsabilidad, base = I.en_plazo + I.fuera_plazo;
    const ind = !I.solicitudes ? 'No registró solicitudes en el período.'
      : !base ? `Registró ${I.solicitudes} solicitudes, pero en esas fechas no había plazos de pedido definidos, por lo que no se puede evaluar el cumplimiento del plazo.`
      : `Realizó ${I.en_plazo} de ${base} solicitudes dentro del plazo de pedido (${I.pct_en_plazo} %).` + (I.fuera_plazo ? ` ${I.fuera_plazo} ${I.fuera_plazo === 1 ? 'fue' : 'fueron'} fuera de plazo${I.urgentes_fuera ? `, ${I.urgentes_fuera} de ellas marcadas como urgentes` : ''}.` : '')
        + (I.plazos_periodo ? ` Pidió en ${I.plazos_con_pedido} de los ${I.plazos_periodo} plazos semanales en que le correspondía.` : '');
    const uso = !U.pedidos_evaluados ? 'No hay pedidos con referencia suficiente para comparar con lo habitual del equipo.'
      : `De ${U.pedidos_evaluados} pedidos evaluados (cada producto en cada semana), ${U.pedidos_evaluados - U.sobre_lo_habitual} estuvieron dentro de lo habitual del equipo (${U.pct_habitual} %)`
        + (U.sobre_lo_habitual ? ` y ${U.sobre_lo_habitual} superaron ${String(R.umbral).replace('.', ',')} veces lo habitual.` : '.')
        + ` Índice de uso: ${decTxt(U.indice)} (1,00 = igual a la mediana del equipo; 2,00 = el doble).`
        + (U.indice !== null && U.indice < 0.6 && Rs.semanas_sin_pedido ? ' Un índice bajo junto con semanas sin pedido sugiere que se usaron insumos de otro box.' : '');
    const frec = R.frecuencia === 'SEMANAL' ? 'cada semana' : 'al menos cada dos semanas';
    const resp = !Rs.semanas_evaluadas ? 'No hay semanas evaluables en el período (ausencias o fuera de contrato).'
      : `Pidió en ${Rs.semanas_con_pedido} de ${Rs.semanas_evaluadas} semanas evaluadas. Con la frecuencia esperada (${frec}) quedaron cubiertas ${Rs.semanas_cubiertas} (${Rs.cobertura} %).`
        + (Rs.semanas_sin_pedido ? ` ${Rs.semanas_sin_pedido} ${Rs.semanas_sin_pedido === 1 ? 'semana quedó' : 'semanas quedaron'} sin pedido propio; la mayor brecha fue de ${Rs.brecha_max} ${Rs.brecha_max === 1 ? 'semana' : 'semanas seguidas'} sin pedir.` : ' No hubo semanas sin pedido.')
        + (Rs.semanas_ausente ? ` Se excluyeron ${Rs.semanas_ausente} ${Rs.semanas_ausente === 1 ? 'semana' : 'semanas'} de ausencia${p.horario ? ' según la app Horario' : ''}.` : '');
    return { ind, uso, resp };
  }
  async function vDesempeno() {
    const h = new Date(), d = new Date(h.getTime() - 89 * 864e5);
    const ops = (v, l, x) => l.map(([a, b]) => `<option value="${a}" ${String(a) === String(x) ? 'selected' : ''}>${b}</option>`).join('');
    V(`<div class="tarjeta"><h2>📋 Desempeño en pedidos</h2>
      <p class="muted">Respaldo para las calificaciones, por funcionario/a y período: <b>cumplimiento de indicaciones</b> (pedir dentro del plazo), <b>uso de recursos</b> (cantidades acordes al uso habitual del equipo) y <b>responsabilidad</b> (pedir cada semana o cada dos semanas para su box).</p>
      <div class="fila"><div class="col"><label>Desde</label><input type="date" id="dsD" value="${S.dsD || isoD(d)}"></div><div class="col"><label>Hasta</label><input type="date" id="dsH" value="${S.dsH || isoD(h)}"></div></div>
      <div class="fila"><div class="col"><label>Frecuencia esperada de pedido</label><select id="dsF">${ops('', [['QUINCENAL', 'Al menos cada dos semanas'], ['SEMANAL', 'Cada semana']], S.dsF || 'QUINCENAL')}</select></div>
        <div class="col"><label>Sobre lo habitual desde</label><select id="dsU">${ops('', [['1.5', '1,5 veces lo habitual'], ['2', '2 veces (el doble)'], ['3', '3 veces']], S.dsU || '2')}</select></div></div>
      <label class="check"><input type="checkbox" id="dsS" ${S.dsS ? 'checked' : ''}> Calcular lo habitual solo con el período evaluado (sin pedidos anteriores, por ejemplo una marcha blanca)</label>
      <p><button class="btn" onclick="App.generarDesempeno()">Ver informe</button></p></div><div id="dsOut"></div>`);
    if (S.desemp) pintarDesempeno();
  }
  async function generarDesempeno() {
    S.dsD = $('#dsD').value; S.dsH = $('#dsH').value; S.dsF = $('#dsF').value; S.dsU = $('#dsU').value; S.dsS = $('#dsS').checked;
    $('#dsOut').innerHTML = '<div class="vacio"><div class="spinner"></div></div>';
    await intentar(async () => { S.desemp = await api('desempeno', { desde: S.dsD, hasta: S.dsH, frecuencia: S.dsF, umbral: S.dsU, solo_periodo: S.dsS }, { silencioso: true }); pintarDesempeno(); });
  }
  function pintarDesempeno() {
    const R = S.desemp, el = $('#dsOut'); if (!el || !R) return;
    const fila = (p, k) => `<tr style="cursor:pointer" onclick="App.verDesempeno(${k})"><td><b>${esc(p.nombre)}</b><br><span class="muted pequeno">${esc(p.cargo)}${p.ausencias.length ? ' · ' + p.ausencias.length + ' ausencia' + (p.ausencias.length > 1 ? 's' : '') : ''}</span></td>
      <td>${chipSem(p.indicaciones.semaforo, pctTxt(p.indicaciones.pct_en_plazo))}<br><span class="muted pequeno">${p.indicaciones.en_plazo}/${p.indicaciones.en_plazo + p.indicaciones.fuera_plazo} en plazo</span></td>
      <td>${chipSem(p.uso.semaforo, pctTxt(p.uso.pct_habitual))}<br><span class="muted pequeno">índice ${decTxt(p.uso.indice)} · ${p.uso.sobre_lo_habitual} sobre lo habitual</span></td>
      <td>${chipSem(p.responsabilidad.semaforo, pctTxt(p.responsabilidad.cobertura))}<br><span class="muted pequeno">${p.responsabilidad.semanas_sin_pedido} sem. sin pedido · brecha ${p.responsabilidad.brecha_max}</span></td>
      <td class="num">${p.responsabilidad.semanas_evaluadas}</td></tr>`;
    el.innerHTML = `<div class="tarjeta"><div class="fila entre"><h2 style="margin:0">Resumen ${fecha(R.desde)} al ${fecha(R.hasta)}</h2>
        <span class="fila" style="gap:6px"><button class="btn sec chico" onclick="App.pdfDesempeno()">🖨 PDF de todos</button><button class="btn sec chico" onclick="App.excelDesempeno()">⬇ Excel</button></span></div>
      ${R.ajustado ? `<p class="aviso">La primera solicitud registrada en la app es del ${fecha(R.primera_solicitud)}: el informe parte desde esa fecha.</p>` : ''}
      ${R.horario.conectado ? `<p class="pequeno">🗓 Jornada, ausencias y feriados tomados de la <a href="${R.horario.url}" target="_blank">app Horario</a> · ${R.horario.asociados} de ${R.personas.length} asociados${R.horario.sin_asociar.length ? ` · <b style="color:var(--rojo)">sin asociar: ${R.horario.sin_asociar.map(esc).join(', ')}</b>` : ''} <button class="btn sec chico" onclick="App.asociarHorarioForm()">Asociar nombres</button></p>`
        : `<p class="muted pequeno">🗓 Ausencias solo las registradas a mano. ${esc(R.horario.motivo || '')}</p>`}
      ${R.solo_periodo ? `<p class="muted pequeno">Lo habitual de cada producto se calcula solo con los pedidos desde el ${fecha(R.inicio_referencia)}.</p>` : ''}
      ${!R.hay_plazos ? '<p class="aviso">No hay plazos de pedido definidos: el cumplimiento del plazo no se puede evaluar (Más → Plazos de pedido).</p>' : ''}
      <div class="leyenda"><span><span class="punto p-verde"></span> Cumple</span><span><span class="punto p-amarillo"></span> Cumple parcialmente</span><span><span class="punto p-rojo"></span> No cumple</span><span><span class="punto p-gris"></span> Sin datos</span></div>
      <div class="tabla-wrap"><table><thead><tr><th>Funcionario/a</th><th>Indicaciones<br><span class="pequeno">% en plazo</span></th><th>Uso de recursos<br><span class="pequeno">% dentro de lo habitual</span></th><th>Responsabilidad<br><span class="pequeno">% semanas cubiertas</span></th><th class="num">Semanas evaluadas</th></tr></thead>
      <tbody>${R.personas.map(fila).join('') || '<tr><td colspan="5" class="muted">No hay funcionarios para evaluar en el período.</td></tr>'}</tbody></table></div>
      <p class="muted pequeno">Semáforos: indicaciones ≥ 90 % cumple y 70–89 % parcial; uso de recursos y responsabilidad ≥ 90 % cumple y 75–89 % parcial. Toque un nombre para ver el detalle, registrar ausencias o imprimir su informe.</p></div>
      <div id="dsDet"></div>`;
    if (S.dsSel !== undefined && R.personas[S.dsSel]) verDesempeno(S.dsSel);
  }
  function verDesempeno(k) {
    const R = S.desemp, p = R.personas[k]; if (!p) return; S.dsSel = k;
    const T = textosDesempeno(p, R), U = p.uso;
    $('#dsDet').innerHTML = `<div class="tarjeta"><div class="fila entre"><h2 style="margin:0">${esc(p.nombre)}</h2>
        <span class="fila" style="gap:6px"><button class="btn sec chico" onclick="App.ausenciasForm(${k})">📅 Ausencias (${p.ausencias.length})</button><button class="btn chico" onclick="App.pdfDesempeno(${k})">🖨 PDF de ${esc(p.nombre.split(' ')[0])}</button></span></div>
      <p class="muted pequeno">${esc(p.cargo)} · evaluado del ${fecha(p.evaluado_desde)} al ${fecha(p.evaluado_hasta)}${R.horario.conectado ? ' · en el Horario: ' + (p.horario ? esc(p.horario) : '<b style="color:var(--rojo)">sin asociar</b>') : ''}</p>
      ${p.ausencias.length ? `<p class="pequeno"><b>Ausencias:</b> ${p.ausencias.map(a => esc(a.motivo) + ' ' + fecha(a.desde) + (a.hasta !== a.desde ? '–' + fecha(a.hasta) : '') + (a.horas ? ' ' + a.horas : '') + ' <span class="muted">(' + (a.fuente === 'Horario' ? 'Horario' : 'a mano') + ')</span>').join(' · ')}</p>` : ''}
      <h3>1. Cumplimiento de indicaciones de jefatura ${chipSem(p.indicaciones.semaforo, SEM_TXT[p.indicaciones.semaforo][0])}</h3><p>${esc(T.ind)}</p>
      <h3>2. Uso de recursos ${chipSem(U.semaforo, SEM_TXT[U.semaforo][0])}</h3><p>${esc(T.uso)}</p>
      ${U.patron.length ? `<details><summary>Lo que pide por semana comparado con lo habitual (${U.patron.length} productos)</summary><div class="tabla-wrap"><table><thead><tr><th>Producto</th><th class="num">Pedidos</th><th class="num">Promedio por semana</th><th class="num">Habitual del equipo</th><th class="num">Veces</th></tr></thead><tbody>
        ${U.patron.map(x => `<tr><td>${esc(x.producto)}</td><td class="num">${x.pedidos}</td><td class="num">${num(x.promedio_semana)}</td><td class="num">${num(x.habitual)}</td><td class="num">${x.veces > R.umbral ? '<b style="color:var(--rojo)">' + decTxt(x.veces) + '</b>' : decTxt(x.veces)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
      ${U.altos.length ? `<details><summary>Pedidos sobre lo habitual (${U.altos.length})</summary><div class="tabla-wrap"><table><thead><tr><th>Semana</th><th>Producto</th><th class="num">Pedido</th><th class="num">Semanas que cubre</th><th class="num">Por semana</th><th class="num">Habitual</th><th class="num">Veces</th></tr></thead><tbody>
        ${U.altos.map(x => `<tr><td>${fecha(x.semana)}</td><td>${esc(x.producto)}</td><td class="num">${num(x.cantidad)}</td><td class="num">${x.cubre}</td><td class="num">${num(x.por_semana)}</td><td class="num">${num(x.habitual)}</td><td class="num"><b>${decTxt(x.veces)}</b></td></tr>`).join('')}</tbody></table></div></details>` : ''}
      <h3>3. Responsabilidad ${chipSem(p.responsabilidad.semaforo, SEM_TXT[p.responsabilidad.semaforo][0])}</h3><p>${esc(T.resp)}</p>
      <div class="chips" style="flex-wrap:wrap">${p.semanas.filter(w => w.estado !== 'FUERA').map(w => `<span class="estado ${ESTADO_SEM[w.estado][1]}" title="${ESTADO_SEM[w.estado][0]}${w.motivo ? ' · ' + esc(w.motivo) : ''}${w.jornada !== undefined ? ' · ' + w.jornada + ' días de jornada, ' + num(w.ausente) + ' de ausencia' : ''}${w.solicitudes.length ? ' · ' + w.solicitudes.join(', ') : ''}">${semRango(w)} ${w.estado === 'PEDIDO' ? '✔' : w.estado === 'SIN' ? '✖' : w.estado === 'CUBIERTA' ? '↺' : '—'}</span>`).join(' ')}</div>
      <p class="muted pequeno">✔ pidió · ↺ cubierta por el pedido de la semana anterior · ✖ sin pedido · — ausente</p>
      <details><summary>Solicitudes del período (${p.solicitudes.length})</summary><div class="tabla-wrap"><table><thead><tr><th>Fecha</th><th>Solicitud</th><th>Plazo</th><th>Prioridad</th><th>Box · turno · programa</th><th class="num">Productos</th></tr></thead><tbody>
        ${p.solicitudes.map(s => `<tr><td>${fecha(s.fecha, true)}</td><td>${esc(s.id)}</td><td>${s.en_plazo === 'SI' ? chipSem('VERDE', 'En plazo') : s.en_plazo === 'NO' ? chipSem('ROJO', 'Fuera de plazo') : chipSem('GRIS', 'Sin plazo')}</td><td>${s.prioridad === 'URGENTE' ? '<b style="color:var(--rojo)">Urgente</b>' : 'Normal'}</td><td class="pequeno">${esc([s.box, s.turno, s.programa].filter(Boolean).join(' · '))}</td><td class="num">${s.productos}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Sin solicitudes.</td></tr>'}</tbody></table></div></details></div>`;
    $('#dsDet').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function ausenciasForm(k) {
    const p = S.desemp.personas[k];
    await intentar(async () => {
      const A = await api('ausencias', { usuario_id: p.usuario_id });
      const deH = p.ausencias.filter(a => a.fuente === 'Horario');
      modal(`<h2>Ausencias de ${esc(p.nombre)}</h2><p class="muted">${S.desemp.horario.conectado && p.horario ? 'Las ausencias de la app Horario se toman solas; aquí se agregan solo las que no estén ahí. No se evalúan las semanas con ausencia en el 60 % o más de sus días de jornada.' : 'Las semanas con 3 días hábiles o más de ausencia no se evalúan (feriado legal, licencia, permiso, capacitación…).'}</p>
        ${deH.length ? `<h3>Desde la app Horario</h3>${deH.map(a => `<div class="item-sol"><span>${esc(a.motivo)} · ${fecha(a.desde)}${a.hasta !== a.desde ? ' al ' + fecha(a.hasta) : ''}${a.horas ? ' · ' + a.horas : ''}</span><span class="muted pequeno">${a.dias} día${a.dias > 1 ? 's' : ''}</span></div>`).join('')}<h3>Registradas a mano</h3>` : ''}
        ${A.ausencias.map(a => `<div class="item-sol"><span>${esc(a.motivo)} · ${fecha(a.desde)} al ${fecha(a.hasta)}<br><span class="muted pequeno">Registrada por ${esc(a.registrado_por)}</span></span><button class="btn peligro chico" onclick="App.eliminarAusencia('${a.id}',${k})">✕</button></div>`).join('') || '<p class="muted">Sin ausencias registradas.</p>'}
        <h3>Agregar</h3><div class="fila"><div class="col"><label>Desde</label><input type="date" id="auD"></div><div class="col"><label>Hasta</label><input type="date" id="auH"></div></div>
        <label>Motivo</label><select id="auM">${A.motivos.map(m => `<option>${esc(m)}</option>`).join('')}</select>
        <div class="fila" style="margin-top:10px"><button class="btn sec" onclick="App.cerrarModal()">Cerrar</button><button class="btn ok" onclick="App.guardarAusencia(${k})">＋ Agregar ausencia</button></div>`);
    });
  }
  async function asociarHorarioForm() {
    await intentar(async () => {
      const H = await api('horarioEstado');
      if (!H.conectado) return toast(H.motivo, true);
      S.horEq = H;
      const ops = u => `<option value="">${u.horario && !u.manual ? 'Automático: ' + esc(u.horario) : 'Sin asociar'}</option>` + H.personas.map(n => `<option value="${esc(n)}" ${u.manual && u.horario === n ? 'selected' : ''}>${esc(n)}</option>`).join('') + `<option value="-" ${u.sin_horario ? 'selected' : ''}>No está en el Horario</option>`;
      modal(`<h2>Asociar con la app Horario</h2><p class="muted">Cada usuario de pedidos se asocia a su nombre en el Horario. La app lo hace sola cuando el nombre coincide; elija a mano los que no coinciden.</p>
        <div class="tabla-wrap"><table><thead><tr><th>Usuario en Pedidos</th><th>Persona en el Horario</th></tr></thead><tbody>
        ${H.usuarios.map((u, i) => `<tr><td>${esc(u.nombre)}${u.activo ? '' : ' <span class="muted pequeno">(inactivo)</span>'}</td><td><select data-u="${u.usuario_id}" style="padding:6px">${ops(u)}</select></td></tr>`).join('')}</tbody></table></div>
        <div class="fila" style="margin-top:10px"><button class="btn sec" onclick="App.cerrarModal()">Cancelar</button><button class="btn ok" onclick="App.guardarAsociacionHorario()">Guardar</button></div>`);
    });
  }
  async function guardarAsociacionHorario() {
    const eq = {}; document.querySelectorAll('#modal select[data-u]').forEach(x => { eq[x.dataset.u] = x.value; });
    await intentar(async () => { await api('guardarEquivalenciasHorario', { equivalencias: eq }); cerrarModal(); toast('Asociación guardada. Recalculando…'); await generarDesempeno(); });
  }
  async function guardarAusencia(k) {
    const p = S.desemp.personas[k];
    await intentar(async () => { await api('guardarAusencia', { usuario_id: p.usuario_id, desde: $('#auD').value, hasta: $('#auH').value, motivo: $('#auM').value }); toast('Ausencia registrada. Recalculando…'); S.dsSel = k; await generarDesempeno(); ausenciasForm(k); });
  }
  async function eliminarAusencia(id, k) {
    await intentar(async () => { await api('eliminarAusencia', { id }); S.dsSel = k; await generarDesempeno(); ausenciasForm(k); });
  }
  /** Informe en PDF: una persona por sección (desde una hoja nueva), listo para adjuntar a la calificación. */
  async function pdfDesempeno(k) {
    const R = S.desemp; if (!R) return;
    const lista = k === undefined ? R.personas : [R.personas[k]];
    if (!lista.length) return toast('No hay funcionarios en el informe.', true);
    await intentar(async () => {
      await cargarPDF();
      const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait' });
      const M = 40, W = 612, H = 792, AZUL = [31, 78, 121], TIT = [36, 89, 145], GRIS = [90, 90, 90];
      const limpio = t => String(t == null ? '' : t).replace(/[→⟶]/g, '>').replace(/[✔]/g, 'Sí').replace(/[^\x00-\xFF‘’“”–—…•]/g, '');
      const frec = R.frecuencia === 'SEMANAL' ? 'cada semana' : 'al menos cada dos semanas';
      const conCab = new Set();
      const cab = () => {
        const pn = doc.getCurrentPageInfo().pageNumber; if (conCab.has(pn)) return; conCab.add(pn);
        doc.setTextColor(0); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(limpio(R.unidad), M, M + 10);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text('Desempeño en la solicitud de insumos', M, M + 24);
        doc.text('Período ' + fecha(R.desde) + ' al ' + fecha(R.hasta), W - M, M + 10, { align: 'right' }); doc.text('Emitido ' + fecha(R.generado, true), W - M, M + 24, { align: 'right' });
        doc.setDrawColor(...AZUL); doc.setLineWidth(1.4); doc.line(M, M + 32, W - M, M + 32);
      };
      const parrafo = (txt, y, tam = 10.5) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(tam); doc.setTextColor(20); const l = doc.splitTextToSize(limpio(txt), W - 2 * M); if (y + l.length * tam * 1.3 > H - M - 20) { doc.addPage(); cab(); y = M + 52; } doc.text(l, M, y, { maxWidth: W - 2 * M, align: 'justify' }); return y + l.length * tam * 1.3; };
      const titulo = (t, y, s) => { if (y > H - M - 90) { doc.addPage(); cab(); y = M + 56; } doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5); doc.setTextColor(...TIT); doc.text(limpio(t), M, y);
        if (s) { const tx = SEM_TXT[s][0], w = doc.getTextWidth(limpio(t)) + 10; doc.setFontSize(9); const tw = doc.getTextWidth(tx) + 12; doc.setFillColor(...SEM_TXT[s][3]); doc.roundedRect(M + w, y - 10, tw, 14, 3, 3, 'F'); doc.setTextColor(...SEM_TXT[s][2]); doc.text(tx, M + w + 6, y); }
        return y + 14; };
      const tabla = (y, head, body, cols, extra) => { doc.autoTable(Object.assign({ startY: y, margin: { left: M, right: M, top: M + 48, bottom: M + 20 }, head: [head], body, theme: 'grid',
        styles: { font: 'helvetica', fontSize: 9, textColor: 20, cellPadding: 3.5, lineColor: [170, 170, 170], lineWidth: 0.5, valign: 'middle' },
        headStyles: { fillColor: [230, 237, 245], textColor: 20, fontStyle: 'bold' }, columnStyles: cols || {}, didDrawPage: () => cab() }, extra || {}));
        return doc.lastAutoTable.finalY + 16; };
      lista.forEach((p, i) => {
        if (i) doc.addPage(); cab();
        const T = textosDesempeno(p, R);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(...TIT); doc.text(limpio(p.nombre), M, M + 62);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(...GRIS);
        let y = M + 80;
        doc.text(limpio((p.cargo ? p.cargo + ' · ' : '') + 'Período evaluado: ' + fecha(p.evaluado_desde) + ' al ' + fecha(p.evaluado_hasta) + ' · frecuencia esperada: ' + frec), M, y);
        if (p.ausencias.length) { y += 14; const al = doc.splitTextToSize(limpio('Ausencias' + (p.horario ? ' (app Horario y registradas a mano)' : '') + ': ' + p.ausencias.map(a => a.motivo + ' ' + fecha(a.desde) + (a.hasta !== a.desde ? ' al ' + fecha(a.hasta) : '') + (a.horas ? ' ' + a.horas : '')).join('; ')), W - 2 * M); doc.text(al, M, y); y += (al.length - 1) * 13; }
        y += 18;
        const res = [['1. Cumplimiento de indicaciones de jefatura', 'Solicitudes dentro del plazo de pedido', pctTxt(p.indicaciones.pct_en_plazo), p.indicaciones.semaforo],
          ['2. Uso de recursos', 'Pedidos dentro de lo habitual del equipo', pctTxt(p.uso.pct_habitual) + (p.uso.indice !== null ? ' (índice ' + decTxt(p.uso.indice) + ')' : ''), p.uso.semaforo],
          ['3. Responsabilidad', 'Semanas cubiertas con pedido propio', pctTxt(p.responsabilidad.cobertura), p.responsabilidad.semaforo]];
        y = tabla(y, ['Factor', 'Indicador', 'Resultado', 'Evaluación'], res.map(r => [r[0], r[1], r[2], SEM_TXT[r[3]][0]]), { 0: { cellWidth: 170, fontStyle: 'bold' }, 2: { cellWidth: 92, halign: 'center' }, 3: { cellWidth: 96, halign: 'center', fontStyle: 'bold' } },
          { styles: { font: 'helvetica', fontSize: 10, textColor: 20, cellPadding: 5, lineColor: [170, 170, 170], lineWidth: 0.5, valign: 'middle' },
            didParseCell: d => { if (d.section === 'body' && d.column.index === 3) { const s = res[d.row.index][3]; d.cell.styles.fillColor = SEM_TXT[s][3]; d.cell.styles.textColor = SEM_TXT[s][2]; } } });
        y = titulo('1. Cumplimiento de indicaciones de jefatura', y + 4, p.indicaciones.semaforo); y = parrafo(T.ind, y + 2) + 6;
        if (p.solicitudes.length) y = tabla(y, ['Fecha', 'Solicitud', 'Plazo', 'Prioridad', 'Box · turno · programa'], p.solicitudes.map(s => [fecha(s.fecha, true), s.id, s.en_plazo === 'SI' ? 'En plazo' : s.en_plazo === 'NO' ? 'Fuera de plazo' : 'Sin plazo', s.prioridad === 'URGENTE' ? 'Urgente' : 'Normal', limpio([s.box, s.turno, s.programa].filter(Boolean).join(' · '))]),
          { 0: { cellWidth: 88 }, 1: { cellWidth: 66 }, 2: { cellWidth: 74 }, 3: { cellWidth: 56 } }, { didParseCell: d => { if (d.section === 'body' && (d.cell.raw === 'Fuera de plazo' || d.cell.raw === 'Urgente')) { d.cell.styles.textColor = [180, 35, 24]; d.cell.styles.fontStyle = 'bold'; } } });
        y = titulo('2. Uso de recursos', y + 2, p.uso.semaforo); y = parrafo(T.uso, y + 2) + 6;
        if (p.uso.patron.length) y = tabla(y, ['Producto', 'Pedidos', 'Promedio por semana', 'Habitual del equipo', 'Veces'], p.uso.patron.slice(0, 12).map(x => [limpio(x.producto), x.pedidos, num(x.promedio_semana), num(x.habitual), decTxt(x.veces)]),
          { 1: { cellWidth: 46, halign: 'right' }, 2: { cellWidth: 70, halign: 'right' }, 3: { cellWidth: 70, halign: 'right' }, 4: { cellWidth: 44, halign: 'right' } },
          { didParseCell: d => { if (d.section === 'body' && d.column.index === 4 && Number(String(d.cell.raw).replace(',', '.')) > R.umbral) { d.cell.styles.textColor = [180, 35, 24]; d.cell.styles.fontStyle = 'bold'; } } });
        y = titulo('3. Responsabilidad', y + 2, p.responsabilidad.semaforo); y = parrafo(T.resp, y + 2) + 6;
        const sems = p.semanas.filter(w => w.estado !== 'FUERA'), filas = [];
        for (let j = 0; j < sems.length; j += 3) filas.push([0, 1, 2].flatMap(c => { const w = sems[j + c]; return w ? [semRango(w), ESTADO_SEM[w.estado][0] + (w.motivo ? ' (' + w.motivo + ')' : '')] : ['', '']; }));
        if (filas.length) y = tabla(y, ['Semana', 'Estado', 'Semana', 'Estado', 'Semana', 'Estado'], filas.map(f => f.map(limpio)), { 0: { cellWidth: 62 }, 2: { cellWidth: 62 }, 4: { cellWidth: 62 } },
          { didParseCell: d => { if (d.section === 'body' && d.column.index % 2 === 1) { const t = String(d.cell.raw); if (t.indexOf('Cubierta') === 0) { d.cell.styles.fillColor = [232, 240, 248]; d.cell.styles.textColor = [31, 78, 121]; return; } const s = t === 'Pidió' ? 'VERDE' : t === 'Sin pedido' ? 'ROJO' : t ? 'GRIS' : null; if (s) { d.cell.styles.fillColor = SEM_TXT[s][3]; d.cell.styles.textColor = SEM_TXT[s][2]; } } } });
        const metodo = `Cómo lo calculé: el plazo es el definido en la app para cada semana (solicitud hecha entre la apertura y la hora límite). Para el uso de recursos llevé cada pedido a cantidad por semana, dividiéndolo por las semanas transcurridas desde el pedido anterior (de 1 a 4), y lo comparé con la mediana del equipo para ese producto en ${R.solo_periodo ? 'el período evaluado' : 'los ' + R.parametros.VENTANA_REF_DIAS + ' días previos'}; un pedido es «sobre lo habitual» si supera ${String(R.umbral).replace('.', ',')} veces esa mediana. Para la responsabilidad, una semana está cubierta si hubo pedido propio ${R.frecuencia === 'SEMANAL' ? 'en ella' : 'en ella o en la semana anterior'}. ${R.horario.conectado ? 'Tomé la jornada, las ausencias y los feriados de la app Horario: no evalué las semanas con ausencia en el 60 % o más de los días de jornada de la persona, ni las que quedan fuera del contrato.' : 'No evalué las semanas con 3 o más días hábiles de ausencia ni las que quedan fuera del contrato.'}${R.solo_periodo ? ' Lo habitual se calculó solo con los pedidos del período evaluado.' : ''} Semáforos: indicaciones cumple con 90 % o más y parcial entre 70 y 89 %; uso y responsabilidad cumplen con 90 % o más y parcial entre 75 y 89 %.`;
        if (y > H - M - 150) { doc.addPage(); cab(); y = M + 56; }
        doc.setFontSize(8.5); doc.setTextColor(...GRIS); doc.setFont('helvetica', 'normal'); const ml = doc.splitTextToSize(limpio(metodo), W - 2 * M); doc.text(ml, M, y + 4, { maxWidth: W - 2 * M, align: 'justify' }); y += ml.length * 11 + 50;
        const an = (W - 2 * M - 40) / 2;
        [['Jefatura Unidad Dental', M], ['Funcionario/a (toma conocimiento)', M + an + 40]].forEach(([t, x]) => { doc.setDrawColor(0); doc.setLineWidth(0.8); doc.line(x, y, x + an, y); doc.setFontSize(10); doc.setTextColor(0); doc.text(t, x + an / 2, y + 14, { align: 'center' }); });
      });
      const n = doc.getNumberOfPages();
      for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(140); doc.text('Página ' + i + ' de ' + n, W - M, H - 18, { align: 'right' }); }
      const nom = 'Desempeno_pedidos_' + (lista.length === 1 ? lista[0].nombre.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]+/g, '_') + '_' : '') + R.desde + '_al_' + R.hasta + '.pdf';
      doc.save(nom); toast('PDF descargado: ' + nom);
    });
  }
  async function excelDesempeno() {
    const R = S.desemp; if (!R) return;
    await intentar(async () => {
      await cargarXLSX();
      const wb = XLSX.utils.book_new(), hoja = (n, filas, anchos) => { const ws = XLSX.utils.aoa_to_sheet(filas); ws['!cols'] = anchos.map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, n); };
      hoja('Resumen', [['Período', fecha(R.desde) + ' al ' + fecha(R.hasta), 'Frecuencia esperada', R.frecuencia === 'SEMANAL' ? 'Cada semana' : 'Al menos cada dos semanas', 'Sobre lo habitual desde', R.umbral + ' veces'], [],
        ['Funcionario/a', 'Cargo', 'Evaluado desde', 'Evaluado hasta', 'Solicitudes', 'En plazo', 'Fuera de plazo', 'Urgentes', '% en plazo', 'Indicaciones', 'Pedidos evaluados', 'Sobre lo habitual', '% dentro de lo habitual', 'Índice de uso', 'Uso de recursos',
          'Semanas evaluadas', 'Semanas con pedido', 'Semanas sin pedido', 'Semanas ausente', 'Mayor brecha (semanas)', '% semanas cubiertas', 'Responsabilidad']].concat(R.personas.map(p => [p.nombre, p.cargo, fecha(p.evaluado_desde), fecha(p.evaluado_hasta),
          p.indicaciones.solicitudes, p.indicaciones.en_plazo, p.indicaciones.fuera_plazo, p.indicaciones.urgentes, p.indicaciones.pct_en_plazo, SEM_TXT[p.indicaciones.semaforo][0],
          p.uso.pedidos_evaluados, p.uso.sobre_lo_habitual, p.uso.pct_habitual, p.uso.indice, SEM_TXT[p.uso.semaforo][0],
          p.responsabilidad.semanas_evaluadas, p.responsabilidad.semanas_con_pedido, p.responsabilidad.semanas_sin_pedido, p.responsabilidad.semanas_ausente, p.responsabilidad.brecha_max, p.responsabilidad.cobertura, SEM_TXT[p.responsabilidad.semaforo][0]])),
        [26, 14, 12, 12, 10, 9, 12, 9, 10, 18, 12, 12, 14, 10, 18, 12, 12, 12, 12, 12, 12, 18]);
      hoja('Semanas', [['Funcionario/a', 'Semana desde', 'Semana hasta', 'Estado', 'Motivo', 'Días de jornada', 'Días de ausencia', 'Solicitudes']].concat(R.personas.flatMap(p => p.semanas.filter(w => w.estado !== 'FUERA').map(w => [p.nombre, fecha(w.semana), fecha(w.hasta), ESTADO_SEM[w.estado][0], w.motivo || '', w.jornada === undefined ? '' : w.jornada, w.ausente === undefined ? '' : w.ausente, w.solicitudes.join(', ')]))), [26, 12, 12, 30, 24, 12, 12, 30]);
      hoja('Ausencias', [['Funcionario/a', 'Motivo', 'Desde', 'Hasta', 'Horas', 'Fuente']].concat(R.personas.flatMap(p => p.ausencias.map(a => [p.nombre, a.motivo, fecha(a.desde), fecha(a.hasta), a.horas || '', a.fuente === 'Horario' ? 'App Horario' : 'Registrada a mano']))), [26, 30, 12, 12, 12, 18]);
      hoja('Sobre lo habitual', [['Funcionario/a', 'Semana', 'Producto', 'Pedido', 'Semanas que cubre', 'Por semana', 'Habitual del equipo', 'Veces', 'Solicitudes']].concat(R.personas.flatMap(p => p.uso.altos.map(x => [p.nombre, fecha(x.semana), x.producto, x.cantidad, x.cubre, x.por_semana, x.habitual, x.veces, x.solicitudes.join(', ')]))), [26, 12, 44, 10, 12, 12, 14, 8, 24]);
      hoja('Solicitudes', [['Funcionario/a', 'Fecha', 'Solicitud', 'Plazo', 'Prioridad', 'Box', 'Turno', 'Programa', 'Productos', 'Estado']].concat(R.personas.flatMap(p => p.solicitudes.map(s => [p.nombre, fecha(s.fecha, true), s.id, s.en_plazo === 'SI' ? 'En plazo' : s.en_plazo === 'NO' ? 'Fuera de plazo' : 'Sin plazo', s.prioridad === 'URGENTE' ? 'Urgente' : 'Normal', s.box, s.turno, s.programa, s.productos, s.estado]))), [26, 16, 12, 14, 10, 10, 12, 22, 10, 12]);
      XLSX.writeFile(wb, 'Desempeno_pedidos_' + R.desde + '_al_' + R.hasta + '.xlsx');
    });
  }

  /* ================= Reporte de consumo y cumplimiento ================= */
  async function vReportes() {
    const h = new Date(), dsd = new Date(h.getTime() - 29 * 864e5), f = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    V(`<div class="tarjeta"><div class="fila"><div class="col"><label>Desde</label><input type="date" id="rpD" value="${S.rpD || f(dsd)}"></div><div class="col"><label>Hasta</label><input type="date" id="rpH" value="${S.rpH || f(h)}"></div>
      <div style="align-self:flex-end"><button class="btn" onclick="App.generarReporte()">Ver reporte</button></div></div></div><div id="rpOut"></div>`);
    generarReporte();
  }
  async function generarReporte() {
    S.rpD = $('#rpD').value; S.rpH = $('#rpH').value;
    $('#rpOut').innerHTML = '<div class="vacio"><div class="spinner"></div></div>';
    await intentar(async () => {
      const r = S.reporte = await api('reporte', { desde: S.rpD, hasta: S.rpH }, { silencioso: true });
      const sem = p => p === null ? '<span class="estado e-gris">sin plazos</span>' : `<span class="estado ${p >= 90 ? 'e-verde' : p >= 70 ? 'e-amarillo' : 'e-rojo'}">${p} %</span>`;
      const t = r.totales, maxE = Math.max(1, ...r.productos.map(x => x.entregado));
      $('#rpOut').innerHTML = `<div class="kpis"><div class="kpi"><b>${t.solicitudes}</b><span>solicitudes</span></div><div class="kpi"><b>${t.pct_en_plazo === null ? '—' : t.pct_en_plazo + ' %'}</b><span>en plazo</span></div>
        <div class="kpi"><b>${t.fuera_plazo}</b><span>fuera de plazo</span></div><div class="kpi"><b>${t.urgentes}</b><span>urgentes</span></div><div class="kpi"><b>${num(t.unidades_entregadas)}</b><span>unidades entregadas</span></div></div>
        <div class="tarjeta"><div class="fila entre"><h2 style="margin:0">Cumplimiento de plazos por funcionario</h2><button class="btn sec chico" onclick="App.descargarCSV()">⬇ Descargar detalle (Excel/CSV)</button></div>
        <div class="leyenda"><span><span class="punto p-verde"></span> ≥ 90 % en plazo</span><span><span class="punto p-amarillo"></span> 70–89 %</span><span><span class="punto p-rojo"></span> &lt; 70 %</span></div>
        <div class="tabla-wrap"><table><thead><tr><th>Funcionario</th><th class="num">Solicitudes</th><th class="num">En plazo</th><th class="num">Fuera de plazo</th><th class="num">Urgentes</th><th class="num">Anuladas</th><th>% en plazo</th><th class="num">Unid. entregadas</th></tr></thead><tbody>
        ${r.personas.map(x => `<tr><td>${esc(x.nombre)}</td><td class="num">${x.solicitudes}</td><td class="num">${x.en_plazo}</td><td class="num">${x.fuera_plazo}</td><td class="num">${x.urgentes}</td><td class="num">${x.anuladas}</td><td>${sem(x.pct_en_plazo)}</td><td class="num">${num(x.unidades_entregadas)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Sin solicitudes en el período.</td></tr>'}</tbody></table></div></div>
        <div class="tarjeta"><h2>Consumo de insumos (entregado por bodega)</h2><p class="muted pequeno">Unidades como las registra AVIS. Toque un producto para ver cuánto retiró cada funcionario.</p>
        <div class="tabla-wrap"><table><thead><tr><th>Producto (AVIS)</th><th>Categoría</th><th class="num">Solicitado</th><th class="num">Entregado</th><th style="min-width:140px"></th></tr></thead><tbody>
        ${r.productos.map((x, k) => `<tr style="cursor:pointer" onclick="App.detalleConsumo(${k})"><td>${esc(x.nombre)}</td><td class="pequeno">${esc(x.categoria)}</td><td class="num">${num(x.solicitado)}</td><td class="num"><b>${num(x.entregado)}</b></td>
          <td><div style="height:8px;background:var(--azul-claro);border-radius:5px"><div style="height:8px;width:${Math.round(x.entregado * 100 / maxE)}%;background:var(--azul-2);border-radius:5px"></div></div></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Sin consumo en el período.</td></tr>'}</tbody></table></div></div>
        <div class="tarjeta"><h2>Por lugar de entrega</h2>${r.boxes.map(b => `<div class="item-sol"><span>${esc(b.box)}</span><span>${b.solicitudes} solicitudes · <b>${num(b.entregado)}</b> unidades</span></div>`).join('') || '<p class="muted">—</p>'}</div>`;
    });
  }
  function detalleConsumo(k) {
    const x = S.reporte.productos[k];
    modal(`<h2>${esc(x.nombre)}</h2><p class="muted">${fecha(S.reporte.desde)} al ${fecha(S.reporte.hasta)} · ${x.solicitudes} solicitudes</p>
      ${Object.entries(x.por_persona).sort((a, b) => b[1] - a[1]).map(([n, v]) => `<div class="item-sol"><span>${esc(n)}</span><b>${num(v)}</b></div>`).join('')}
      <p><button class="btn sec bloque" onclick="App.cerrarModal()">Cerrar</button></p>`);
  }
  function descargarCSV() {
    const r = S.reporte; if (!r) return;
    const q = v => { const t = String(v === null || v === undefined ? '' : v); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const csv = '\uFEFF' + [r.detalle_columnas].concat(r.detalle).map(f => f.map(q).join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'consumo_' + r.desde + '_al_' + r.hasta + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  }
  const CAMPOS_CFG = [['NOMBRE_UNIDAD', 'Nombre de la unidad (aparece en correos e informes)'], ['NOMBRE_DROGUERIA', 'Nombre destinatario Droguería'], ['CORREO_DROGUERIA', 'Correo encargado/a de Droguería (planilla Farmacia)'],
    ['NOMBRE_BODEGA_CENTRAL', 'Nombre destinatario Bodega Central'], ['CORREO_BODEGA_CENTRAL', 'Correo encargada de Bodega Central Dental'], ['CORREOS_COPIA', 'Correos en copia de todos los envíos (separados por coma)'],
    ['CORREOS_AVISO_SOLICITUD', 'Correos que reciben aviso de cada nueva solicitud de TONS (vacío = sin aviso)'], ['SEGURIDAD_PCT', '% de seguridad para el pedido sugerido'],
    ['BOXES', 'Lugares de entrega (separados por coma)'], ['SILLONES', 'Sillones de AVIS y su box (para leer las guías de despacho; ej.: SILLON 1=Box 11)'], ['TURNOS', 'Turnos que se eligen al solicitar (separados por coma)'], ['PROGRAMAS', 'Programas que se eligen al solicitar (separados por coma)'], ['AVISO_VIGENCIA_DIAS', 'Días de anticipación para avisar vencimiento de accesos'], ['CORREOS_AVISO_CALENDARIO', 'Correos adicionales para el aviso de pedido central y repaso (separados por coma)'], ['HORARIO_PLANILLA', 'Planilla de la app Horario (enlace o ID): jornada y ausencias para el informe de desempeño']];
  async function vConfig() {
    V('<div class="vacio"><div class="spinner"></div></div>');
    await intentar(async () => {
      const c = await api('config', {}, { silencioso: true });
      if (S.vista !== 'config') return;
      V(`<div class="tarjeta"><h2>Plazos de pedido</h2><label>Solicitudes hechas fuera de plazo</label><select id="cfg_PLAZO_MODO"><option value="MARCAR">Se aceptan y quedan marcadas como fuera de plazo</option><option value="BLOQUEAR">Se bloquean, salvo urgentes con motivo escrito</option></select></div>
        <div class="tarjeta"><h2>Datos de envío</h2>${CAMPOS_CFG.map(x => `<label>${x[1]}</label><input id="cfg_${x[0]}" value="${esc(c[x[0]])}">`).join('')}
        <p><button class="btn ok bloque" onclick="App.guardarConfig()">Guardar configuración</button></p></div>
        <div class="tarjeta"><h2>Plantillas oficiales</h2>
        <p>Planilla Farmacia (abastecimiento): <span class="estado ${c.plantilla_farmacia ? 'e-verde">Registrada' : 'e-rojo">Falta'}</span></p>
        <p>Planilla Bodega Central: <span class="estado ${c.plantilla_bodega ? 'e-verde">Registrada' : 'e-rojo">Falta'}</span></p>
        <p class="enlaces">${c.carpeta_url ? `<a href="${c.carpeta_url}" target="_blank">Abrir carpeta del sistema en Drive</a>` : ''}<a href="${c.planilla_datos_url}" target="_blank">Abrir base de datos</a></p></div>
        <div class="tarjeta" style="border:1px solid var(--rojo-f)"><h2 style="color:var(--rojo)">Datos de prueba</h2>
        <p class="muted">Antes de empezar a usar la app con el equipo, puede borrar todas las solicitudes de prueba. Usuarios, catálogo, fotos, cortes y plazos se mantienen.</p>
        <label>Para borrar todas las solicitudes, escriba <b>BORRAR</b></label><input id="bsConf" autocomplete="off">
        <p><button class="btn peligro" onclick="App.borrarTodasSolicitudes()">🗑 Borrar todas las solicitudes</button></p></div>`);
      $('#cfg_PLAZO_MODO').value = c.PLAZO_MODO === 'BLOQUEAR' ? 'BLOQUEAR' : 'MARCAR';
    });
  }
  async function borrarTodasSolicitudes() {
    if ($('#bsConf').value.trim().toUpperCase() !== 'BORRAR') return toast('Escriba BORRAR para confirmar.', true);
    await intentar(async () => { const r = await api('eliminarSolicitudes', { todas: true, confirmacion: 'BORRAR' }); $('#bsConf').value = ''; S.inicio = null; cargarInicio(); toast(r.eliminadas + ' solicitudes eliminadas.'); });
  }
  async function guardarConfig() {
    const d = { PLAZO_MODO: $('#cfg_PLAZO_MODO').value }; CAMPOS_CFG.forEach(x => d[x[0]] = $('#cfg_' + x[0]).value);
    await intentar(async () => { await api('guardarConfig', d); toast('Configuración guardada.'); });
  }

  /* ---------------- Utilidades de UI ---------------- */
  let tBuscar;
  function buscar(v) { S.q = v; clearTimeout(tBuscar); tBuscar = setTimeout(pintarLista, 150); }
  function buscarAdmin(v) { S.filtro.qa = v; clearTimeout(tBuscar); tBuscar = setTimeout(pintarCatAdmin, 150); }
  function categoria(c) { S.cat = c; vCatalogo(); }
  function filtrar(k, v) {
    S.filtro[k] = v;
    ({ bandeja: vBandeja, corteTab: pintarCorte, soloPedido: pintarCorte, recep: pintarRecepcion, cat: () => vCatAdmin(), usu: pintarUsuarios, coTab: pintarConsolidado, coSolo: pintarConsolidado, coBase: () => {}, prepAgrupar: pintarPreparacion, prepIncluir: vPreparar, guiasTab: () => { S.gEdit = null; vGuias(); } })[k]();
  }
  async function instalarApp() { if (!S.instalar) return; S.instalar.prompt(); await S.instalar.userChoice; S.instalar = null; render(); }

  const VISTAS = { catalogo: vCatalogo, carrito: vCarrito, mis: vMis, perfil: vPerfil, bandeja: vBandeja, corte: vCorte, recepcion: vRecepcion, catadmin: () => vCatAdmin(), usuarios: vUsuarios, config: vConfig, mas: vMas, plazos: vPlazos, reportes: vReportes, consolidado: vConsolidado, preparar: vPreparar, guias: vGuias, calendario: vCalendario, desempeno: vDesempeno };

  window.App = { asociarHorarioForm, guardarAsociacionHorario, generarDesempeno, verDesempeno, ausenciasForm, guardarAusencia, eliminarAusencia, pdfDesempeno, excelDesempeno, calCampo, calQuitar, calAgregar, calBuscar, calEsencial, calProponer, calNinguno, calPlanillas, guardarCalendario, guardarEsenciales, importarCalendario, ctTipoCambio, mostrarRM, edSinCambio, quitarAjustes, abrirGuiaSalida, edCambiarProd, edAceptarCambio, editarSolicitudForm, edCant, edQuitar, edAgregar, guardarEdicionSol, buscarSolGuia, agregarSolGuia, editarGuia, geLinea, geQuitarLinea, geAgregarLinea, geElegir, geBuscar, geAgregarSol, geSimular, geGuardar, cerrarEditorGuia, leerGuias, elegirSolGuia, aplicarGuia, aplicarTodasGuias, anularGuia, verFaltantes, excelFaltantes, login, logout, cambiarClave, ir, refrescar, buscar, buscarAdmin, categoria, filtrar, sumar, fijar, verFoto, cerrarModal, vaciarCarrito, enviarSolicitud, anular,
    atender, confirmarAtencion, semana, irSemana, entregarGrupoForm, entregarGrupo, imprimirPreparacion, excelPreparacion, marcarGrupo, marcarTodos, rechazar: id => { if (confirm('¿Registrar que no se entregó nada de esta solicitud?')) confirmarAtencion(id, true); },
    importarAvis, crearCorte, abrirCorte, editarCorte, guardarCorte: () => guardarCorte(false), conformarCorte, reabrirCorte, eliminarCorte, eliminarCorteOk, rehacerCorteForm, rehacerCorte, salirCorte, enviarCorteForm, enviarCorte,
    leerDespacho, crearRecepcion, abrirRecepcion, editarRecep, guardarRecepcion: () => guardarRecepcion(false), cerrarRecepcion, salirRecepcion, enviarRecepcionForm, enviarRecepcion,
    editarProducto, filasPlanilla: () => filasPlanilla(), guardarProducto, subirFoto, quitarFoto, importarFotosForm, leerFotosPlanilla, cargarFotosPlanilla, descargarClasificacion, importarClasifForm, leerClasificacion, aplicarClasificacion, borrarFotosForm, borrarFotos, depurarCatalogoForm, depurarCatalogo, cambiarModo, eliminarSolicitud, eliminarUsuarioForm, eliminarUsuario, borrarTodasSolicitudes, cargarConsolidado, descargarConsolidado, descargarConsolidadoDetalle, editarUsuario, tipoContrato, guardarUsuario, resetClave, guardarConfig, instalarApp,
    guardarPlazo: id => guardarPlazo(typeof id === 'string' ? id : ''), editarPlazo, eliminarPlazo, generarReporte, detalleConsumo, descargarCSV };

  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.instalar = e; if (S.vista === 'perfil') render(); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  render();
  if (S.token && S.usuario) cargarInicio();
})();
