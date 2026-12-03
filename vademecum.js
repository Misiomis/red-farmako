/* =========================================================
   Red Farmako · Vademécum por obra social (#vademecum)
   Vista propia dentro de la tienda: menú ☰ → Vademécum.
   Enlace directo: https://misiomis.github.io/red-farmako/#vademecum
   Cada obra social tiene su archivo en data/ y se actualiza por separado
   (ver tools/vademecum/LEEME.md). La búsqueda queda en la dirección
   (#vademecum?os=…&q=…) para recargar o compartir.
   ========================================================= */
(() => {
  /**
   * Obras sociales. Un archivo por listado: data/vademecum-<id>.json con
   * { fuente, generado, total, columnas: ["droga","producto","presentacion"], filas: [[d, p, pr], …] }.
   * Si el archivo dice "pendiente": true (o no tiene filas), la pestaña muestra
   * "Listado de <nombre> pendiente de carga".
   */
  const LISTAS = [
    { id: 'camara-tabaco', nombre: 'Cámara de Tabaco', archivo: 'data/vademecum-camara-tabaco.json' },
    { id: 'aptm', nombre: 'APTM', archivo: 'data/vademecum-aptm.json' },
  ];
  const DEFAULT = LISTAS[0].id;     // la primera visita abre Cámara de Tabaco
  const OS_KEY = 'rf_vade_os';      // última obra social elegida en este equipo
  const PAGE = 60;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const esc = s => String(s ?? '').normalize('NFC').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => n.toLocaleString('es-AR');
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* modo privado */ } };

  const view = $('#vademecum');
  if (!view) return;
  const input = $('#vadeInput');
  const clearBtn = $('#vadeClear');
  const groupChk = $('#vadeGroup');
  const presChk = $('#vadePres');
  const resultsEl = $('#vadeResults');
  const countEl = $('#vadeCount');
  const chipEl = $('#vadeChip');
  const stateEl = $('#vadeState');
  const moreBtn = $('#vadeMore');
  const noteEl = $('#vadeNote');
  const osOpts = $('#vadeOSOpts');
  const navLink = $('[data-nav-vade]');
  const baseTitle = document.title;

  /** Estado de la consulta; vive también en la dirección. */
  const st = { os: DEFAULT, q: '', mode: 'todos', comp: null, group: false, pres: false };
  const cache = {};       // id → { meta, rows } | { pending: true }
  const loading = {};     // id → promesa de descarga
  let rows = null;        // registros del listado activo, en el orden de la fuente
  let list = [];          // resultados actuales [{ r, n }]
  let shown = 0;
  let toks = [];
  let open = false;

  /* ---------------- Selector de obra social ---------------- */

  osOpts.innerHTML = LISTAS.map(l => `<label class="vade__os-opt">
      <input type="radio" name="vadeOS" value="${esc(l.id)}" />
      <span><svg class="i vade__os-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>${esc(l.nombre)}<small class="vade__os-tag" data-os-tag="${esc(l.id)}" hidden>Pendiente</small></span>
    </label>`).join('');

  /* ---------------- Normalización y búsqueda ---------------- */

  // "+", ",", ";", "/" y espacios separan palabras. Sin tildes ni mayúsculas.
  const SEP = /[\s+,;/]+/;
  const words = s => norm(s).split(SEP).map(w => w.replace(/\.+$/, '')).filter(Boolean);
  const key = ws => [...ws].sort().join(' ');

  function prep(d, p, pr, i) {
    const wd = words(d), wp = words(p);
    return { d, p, pr, i, nd: norm(d), np: norm(p), wd, wp, kd: key(wd), kp: key(wp), kdp: key([...wd, ...wp]) };
  }

  /**
   * Registros que contienen todas las palabras buscadas (en droga, producto o ambos).
   * Orden: exacta (mismas palabras que el campo, en cualquier orden) > palabra completa
   * > parcial. Empates: orden del listado original.
   */
  function compute() {
    if (st.comp !== null) return rows.filter(r => r.d === st.comp);
    if (!toks.length) return rows;
    const inD = st.mode !== 'producto', inP = st.mode !== 'droga';
    const qk = key(toks);
    const tiers = [[], [], []];
    for (const r of rows) {
      let whole = true, ok = true;
      for (const t of toks) {
        const hit = (inD && r.nd.includes(t)) || (inP && r.np.includes(t));
        if (!hit) { ok = false; break; }
        if (whole && !((inD && r.wd.includes(t)) || (inP && r.wp.includes(t)))) whole = false;
      }
      if (!ok) continue;
      const exact = (inD && r.kd === qk) || (inP && r.kp === qk) || (inD && inP && r.kdp === qk);
      tiers[exact ? 0 : whole ? 1 : 2].push(r);
    }
    return tiers.flat();
  }

  /** Agrupa solo filas idénticas: misma obra social (listado activo), droga, producto y presentación. */
  function group(arr) {
    const m = new Map();
    for (const r of arr) {
      const k = r.d + '\u0001' + r.p + '\u0001' + r.pr;
      if (m.has(k)) m.get(k).n++;
      else m.set(k, { r, n: 1 });
    }
    return [...m.values()];
  }

  /** Resalta lo buscado sin perder la escritura original (tildes, mayúsculas, símbolos). */
  function hl(s, on) {
    if (!s) return '<span class="vnone" title="Sin dato en el listado">—</span>';
    if (!on || !toks.length) return esc(s);
    const chars = [...s];
    const map = [];
    let n = '';
    chars.forEach((c, k) => { const x = norm(c); for (let j = 0; j < x.length; j++) map.push(k); n += x; });
    const mark = new Array(chars.length).fill(false);
    for (const t of toks) {
      for (let i = n.indexOf(t); i >= 0; i = n.indexOf(t, i + t.length)) {
        for (let j = i; j < i + t.length; j++) mark[map[j]] = true;
      }
    }
    let out = '', on2 = false;
    chars.forEach((c, k) => {
      if (mark[k] !== on2) { out += mark[k] ? '<mark>' : '</mark>'; on2 = mark[k]; }
      out += esc(c);
    });
    return out + (on2 ? '</mark>' : '');
  }

  /* ---------------- Dibujo ---------------- */

  function rowHTML({ r, n }) {
    const hD = st.comp === null && st.mode !== 'producto';
    const hP = st.comp === null && st.mode !== 'droga';
    const drug = r.d
      ? (st.comp === null
        ? `<button type="button" class="vdrug" data-comp="${r.i}" title="Ver todos los productos con esta composición">${hl(r.d, hD)}</button>`
        : `<span class="vdrug vdrug--static">${esc(r.d)}</span>`)
      : hl('', false);
    const pres = !st.pres ? ''
      : `<td class="vtable__pr" data-label="Presentación">${r.pr ? esc(r.pr) : '<span class="vnone vnone--pres">Sin presentación informada</span>'}</td>`;
    return `<tr>
      <td class="vtable__d" data-label="Droga">${drug}</td>
      <td class="vtable__p" data-label="Producto">${hl(r.p, hP)}</td>
      ${pres}
      ${st.group ? `<td class="vtable__n" data-label="Veces"><span class="vtimes" title="Aparece ${n} ${n === 1 ? 'vez' : 'veces'} en el listado">×${n}</span></td>` : ''}
    </tr>`;
  }

  function tableHTML() {
    return `<table class="vtable${st.group ? ' vtable--group' : ''}${st.pres ? ' vtable--pres' : ''}">
      <thead><tr><th scope="col" class="vtable__d">Droga</th><th scope="col" class="vtable__p">Producto</th>${st.pres ? '<th scope="col" class="vtable__pr">Presentación</th>' : ''}${st.group ? '<th scope="col" class="vtable__n">Veces</th>' : ''}</tr></thead>
      <tbody></tbody></table>`;
  }

  function updateMore() {
    const left = list.length - shown;
    moreBtn.hidden = left <= 0;
    moreBtn.textContent = `Ver más · quedan ${fmt(left)}`;
  }

  function appendNext() {
    if (shown >= list.length) return;
    $('tbody', resultsEl).insertAdjacentHTML('beforeend', list.slice(shown, shown + PAGE).map(rowHTML).join(''));
    shown = Math.min(shown + PAGE, list.length);
    updateMore();
  }

  function countText(total, uniq) {
    const g = st.group ? `${fmt(uniq)} ${uniq === 1 ? 'fila única' : 'filas únicas'} · ` : '';
    if (st.comp !== null) return `${g}${fmt(total)} ${total === 1 ? 'producto' : 'productos'} con esta composición`;
    if (!toks.length) return `${g}${fmt(total)} registros en el vademécum`;
    return `${g}${fmt(total)} ${total === 1 ? 'coincidencia' : 'coincidencias'}`;
  }

  function search() {
    const L = listaActual();
    const c = cache[L.id];
    if (!c) return;
    if (c.pending) { showPending(L); return; }
    rows = c.rows;
    toks = st.comp === null ? words(st.q) : [];
    const base = compute();
    list = st.group ? group(base) : base.map(r => ({ r, n: 1 }));
    shown = 0;
    renderChip();
    countEl.textContent = countText(base.length, list.length);
    if (!list.length) {
      resultsEl.innerHTML = '';
      moreBtn.hidden = true;
      stateEl.hidden = false;
      stateEl.innerHTML = `<p class="vade__state-title">No encontramos coincidencias</p>
        <p>Revisá cómo está escrito, probá con una parte de la palabra o buscá en “Todos”.</p>
        <button type="button" class="btn btn--primary" data-vade-clear>Limpiar búsqueda</button>`;
      return;
    }
    stateEl.hidden = true;
    resultsEl.innerHTML = tableHTML();
    appendNext();
  }

  /**
   * Mostrar u ocultar la presentación: mismos resultados, mismo orden y la misma
   * cantidad de filas cargadas; solo cambia lo visible. La fila que estaba arriba
   * de la pantalla queda en el mismo lugar.
   */
  function redrawSameRows() {
    const tbody = $('tbody', resultsEl);
    if (!tbody) return;
    const trs = $$('tr', tbody);
    const top = $('#vadeTools').getBoundingClientRect().bottom;
    const k = trs.findIndex(tr => tr.getBoundingClientRect().bottom > top + 1);
    const before = k >= 0 ? trs[k].getBoundingClientRect().top : 0;
    resultsEl.innerHTML = tableHTML();
    $('tbody', resultsEl).innerHTML = list.slice(0, shown).map(rowHTML).join('');
    updateMore();
    if (k > 0) {
      const after = $$('tbody tr', resultsEl)[k].getBoundingClientRect().top;
      scrollBy({ top: after - before, behavior: 'instant' });
    }
  }

  function renderChip() {
    chipEl.hidden = st.comp === null;
    if (st.comp === null) return;
    chipEl.innerHTML = `<span class="vade__chip-label">Composición</span>
      <b>${esc(st.comp)}</b>
      <button type="button" class="vade__chip-x" data-vade-uncomp aria-label="Quitar filtro de composición y volver a la búsqueda">
        <svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
  }

  function showLoading() {
    countEl.textContent = 'Cargando vademécum…';
    stateEl.hidden = true;
    moreBtn.hidden = true;
    chipEl.hidden = true;
    resultsEl.innerHTML = `<div class="vskel" aria-hidden="true">${'<span></span>'.repeat(8)}</div>`;
  }

  function showError() {
    resultsEl.innerHTML = '';
    moreBtn.hidden = true;
    countEl.textContent = 'No se pudo cargar el vademécum.';
    stateEl.hidden = false;
    stateEl.innerHTML = `<p class="vade__state-title">No pudimos cargar el vademécum</p>
      <p>Revisá la conexión a internet e intentá de nuevo.</p>
      <button type="button" class="btn btn--primary" data-vade-retry>Reintentar</button>`;
  }

  function showPending(L) {
    const msg = `Listado de ${L.nombre} pendiente de carga`;
    rows = null; list = []; shown = 0;
    resultsEl.innerHTML = '';
    moreBtn.hidden = true;
    chipEl.hidden = true;
    countEl.textContent = msg;
    const otra = LISTAS.find(l => l.id !== L.id && !cache[l.id]?.pending);
    stateEl.hidden = false;
    stateEl.innerHTML = `<p class="vade__state-title">${esc(msg)}</p>
      <p>Todavía no está cargado el vademécum de ${esc(L.nombre)}. Apenas se publique, aparece acá.</p>
      ${otra ? `<button type="button" class="btn btn--primary" data-vade-os="${esc(otra.id)}">Consultar ${esc(otra.nombre)}</button>` : ''}`;
  }

  /* ---------------- Datos ---------------- */

  const listaActual = () => LISTAS.find(l => l.id === st.os) || LISTAS[0];

  function fetchLista(L) {
    if (cache[L.id]) return Promise.resolve();
    if (loading[L.id]) return loading[L.id];
    loading[L.id] = fetch(L.archivo, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(j => {
        if (!Array.isArray(j.filas)) throw new Error('Formato inválido');
        cache[L.id] = j.pendiente || !j.filas.length
          ? { pending: true }
          : { meta: j, rows: j.filas.map(([d, p, pr], i) => prep(d ?? '', p ?? '', pr ?? '', i)) };
        const tag = $(`[data-os-tag="${L.id}"]`, osOpts);
        if (tag) tag.hidden = !cache[L.id].pending;
      })
      .finally(() => { delete loading[L.id]; });
    return loading[L.id];
  }

  /** Carga el listado activo (si hace falta) y dibuja; ignora respuestas de un listado que ya no está activo. */
  function load() {
    const L = listaActual();
    lsSet(OS_KEY, L.id);            // la próxima visita abre la última obra social consultada
    renderHead(L);
    if (!cache[L.id]) showLoading();
    return fetchLista(L).then(
      () => {
        if (st.os !== L.id) return;
        renderHead(L);
        search();
        LISTAS.forEach(o => { if (o.id !== L.id) fetchLista(o).catch(() => {}); });
      },
      () => { if (st.os === L.id) showError(); },
    );
  }

  function renderHead(L) {
    $('#vadeTitle').innerHTML = `Vademécum <em>${esc(L.nombre)}</em>`;
    if (open) document.title = `Vademécum ${L.nombre} · Red Farmako`;
    $$('input[name="vadeOS"]', osOpts).forEach(r => { r.checked = r.value === L.id; });
    $('.vade__src', noteEl)?.remove();
    const meta = cache[L.id]?.meta;
    if (meta?.generado) {
      const [y, m, d] = meta.generado.split('-').map(Number);
      const f = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
      noteEl.insertAdjacentHTML('beforeend', ` <span class="vade__src">Listado de ${esc(L.nombre)} actualizado el ${esc(f)}.</span>`);
    }
  }

  /* ---------------- Dirección (#vademecum?os=…&q=…) ---------------- */

  const isVadeHash = () => location.hash === '#vademecum' || location.hash.startsWith('#vademecum?');

  function readHash() {
    const i = location.hash.indexOf('?');
    const p = new URLSearchParams(i >= 0 ? location.hash.slice(i + 1) : '');
    const valid = id => LISTAS.some(l => l.id === id);
    st.os = valid(p.get('os')) ? p.get('os') : valid(lsGet(OS_KEY)) ? lsGet(OS_KEY) : DEFAULT;
    st.q = p.get('q') || '';
    st.mode = ['droga', 'producto'].includes(p.get('modo')) ? p.get('modo') : 'todos';
    st.comp = p.has('droga') ? p.get('droga') : null;
    st.group = p.get('agrupar') === '1';
    st.pres = p.get('presentacion') === '1';
  }

  function hashFor() {
    const p = new URLSearchParams();
    if (st.os !== DEFAULT) p.set('os', st.os);
    if (st.q) p.set('q', st.q);
    if (st.mode !== 'todos') p.set('modo', st.mode);
    if (st.comp !== null) p.set('droga', st.comp);
    if (st.group) p.set('agrupar', '1');
    if (st.pres) p.set('presentacion', '1');
    const qs = p.toString();
    return '#vademecum' + (qs ? '?' + qs : '');
  }

  // replaceState / pushState no disparan "hashchange": no se vuelve a dibujar dos veces.
  const writeHash = (push = false) => history[push ? 'pushState' : 'replaceState'](push ? { vadeComp: true } : null, '', hashFor());

  function syncControls() {
    if (input.value !== st.q) input.value = st.q;
    clearBtn.hidden = !st.q && st.comp === null;
    $$('input[name="vadeMode"]', view).forEach(r => { r.checked = r.value === st.mode; });
    $$('input[name="vadeOS"]', osOpts).forEach(r => { r.checked = r.value === st.os; });
    groupChk.checked = st.group;
    presChk.checked = st.pres;
  }

  /* ---------------- Abrir / cerrar la vista ---------------- */

  function show(on) {
    open = on;
    view.hidden = !on;
    document.body.classList.toggle('is-vade', on);
    if (navLink) on ? navLink.setAttribute('aria-current', 'page') : navLink.removeAttribute('aria-current');
    if (!on) document.title = baseTitle;
  }

  function route() {
    if (!isVadeHash()) {
      if (!open) return;
      show(false);
      // Al salir hacia una sección (#ofertas, #sucursales…) se la muestra.
      const id = decodeURIComponent(location.hash.slice(1));
      const target = id && document.getElementById(id);
      target ? target.scrollIntoView({ behavior: 'instant' }) : scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    const entering = !open;
    readHash();
    show(true);
    syncControls();
    load();
    if (entering) {
      scrollTo({ top: 0, behavior: 'instant' });
      if (matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
    }
  }

  /** Para la tienda: salir del vademécum antes de ir a una sección (sucursal, categoría, búsqueda). */
  window.RFVademecum = {
    isOpen: () => open,
    leave(hash = '#ofertas') { if (!open) return; history.pushState(null, '', hash); show(false); },
  };

  // La barra de búsqueda queda fija justo debajo del encabezado de la tienda.
  const header = $('#header');
  if (header) {
    const setTop = () => {
      const pos = getComputedStyle(header).position;
      document.documentElement.style.setProperty('--vade-top', (pos === 'sticky' || pos === 'fixed' ? header.offsetHeight : 0) + 'px');
    };
    setTop();
    if ('ResizeObserver' in window) new ResizeObserver(setTop).observe(header);
    addEventListener('resize', setTop);
  }

  /* ---------------- Eventos ---------------- */

  let debounce;
  input.addEventListener('input', () => {
    st.q = input.value;
    st.comp = null;               // escribir empieza una búsqueda nueva
    clearBtn.hidden = !st.q;
    writeHash();
    clearTimeout(debounce);
    debounce = setTimeout(search, 80);
  });
  input.addEventListener('keydown', e => { if (e.key === 'Escape' && input.value) { e.preventDefault(); clearSearch(); } });

  function clearSearch() {
    st.q = ''; st.comp = null;
    syncControls();
    writeHash();
    search();
    input.focus();
  }
  clearBtn.addEventListener('click', clearSearch);

  function setOS(id) {
    if (id === st.os) return;
    st.os = id;
    st.comp = null;               // la composición es propia de cada listado; el texto buscado se conserva
    writeHash();
    syncControls();
    load();
  }
  osOpts.addEventListener('change', e => { if (e.target.name === 'vadeOS') setOS(e.target.value); });

  $$('input[name="vadeMode"]', view).forEach(r => r.addEventListener('change', () => {
    st.mode = r.value;
    writeHash();
    search();
  }));
  groupChk.addEventListener('change', () => { st.group = groupChk.checked; writeHash(); search(); });
  presChk.addEventListener('change', () => { st.pres = presChk.checked; writeHash(); redrawSameRows(); });

  function focusResults() {
    // Lleva el inicio de la lista justo debajo de la barra fija de búsqueda.
    const top = $('.vade__bar').getBoundingClientRect().top + scrollY - $('#vadeTools').offsetHeight - 12;
    if (scrollY > top) scrollTo({ top, behavior: 'instant' });
  }

  view.addEventListener('click', e => {
    const drug = e.target.closest('[data-comp]');
    if (drug) {
      st.comp = rows[+drug.dataset.comp].d;
      writeHash(true);
      syncControls();
      search();
      focusResults();
      $('.vade__chip-x', chipEl)?.focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('[data-vade-uncomp]')) {
      // Si el filtro se abrió desde una búsqueda, "volver" restaura exactamente esa búsqueda.
      if (history.state?.vadeComp) { history.back(); return; }
      st.comp = null; writeHash(); syncControls(); search(); input.focus({ preventScroll: true });
      return;
    }
    const os = e.target.closest('[data-vade-os]');
    if (os) { setOS(os.dataset.vadeOs); return; }
    if (e.target.closest('[data-vade-clear]')) { st.mode = 'todos'; clearSearch(); return; }
    if (e.target.closest('[data-vade-retry]')) load();
  });

  moreBtn.addEventListener('click', appendNext);
  // Carga progresiva: al acercarse al final se agregan más filas solas.
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(es => { if (open && es.some(e => e.isIntersecting) && !moreBtn.hidden) appendNext(); }, { rootMargin: '600px 0px' }).observe(moreBtn);
  }

  addEventListener('hashchange', route);
  route();
})();
