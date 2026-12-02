/* =========================================================
   Red Farmako · Vademécum Cámara de Tabaco
   Herramienta interna de mostrador en /vademecum/ (no se enlaza desde la tienda).
   Datos: ../data/vademecum.json (se regeneran con tools/vademecum/extraer.mjs).
   La búsqueda queda en la dirección (#q=…&modo=…) para recargar o compartir.
   ========================================================= */
(() => {
  /**
   * Listados disponibles. Para sumar el de otra obra social: copiar su JSON en ../data/
   * (mismo formato que vademecum.json) y agregar una línea acá. Con dos o más listados
   * aparece un selector arriba del buscador.
   */
  const LISTAS = [
    { id: 'camara-tabaco', nombre: 'Cámara de Tabaco', archivo: '../data/vademecum.json' },
  ];
  const PAGE = 60;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const esc = s => String(s ?? '').normalize('NFC').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const view = $('#vademecum');
  const input = $('#vadeInput');
  const clearBtn = $('#vadeClear');
  const groupChk = $('#vadeGroup');
  const resultsEl = $('#vadeResults');
  const countEl = $('#vadeCount');
  const chipEl = $('#vadeChip');
  const stateEl = $('#vadeState');
  const moreBtn = $('#vadeMore');
  const noteEl = $('#vadeNote');
  const fmt = n => n.toLocaleString('es-AR');

  /** Estado de la búsqueda; vive también en la dirección (#vademecum?q=…&modo=…). */
  const st = { lista: LISTAS[0].id, q: '', mode: 'todos', comp: null, group: false };
  let rows = null;        // registros preparados del listado activo, en el orden de la fuente
  const cache = {};       // listados ya descargados
  let meta = null;
  let loading = null;
  let list = [];          // resultados actuales [{ r, n }]
  let shown = 0;
  let toks = [];

  /* ---------------- Normalización y búsqueda ---------------- */

  // "+" , ";" y espacios separan palabras. Sin tildes ni mayúsculas.
  const SEP = /[\s+,;]+/;
  const words = s => norm(s).split(SEP).map(w => w.replace(/\.+$/, '')).filter(Boolean);
  const tokens = q => words(q);
  const key = ws => [...ws].sort().join(' ');

  function prep(d, p, i) {
    const wd = words(d), wp = words(p);
    return { d, p, i, nd: norm(d), np: norm(p), wd, wp, kd: key(wd), kp: key(wp), kdp: key([...wd, ...wp]) };
  }

  /**
   * Devuelve los registros que contienen todas las palabras buscadas.
   * Orden: coincidencia exacta (mismas palabras que el campo, en cualquier orden),
   * después palabra completa, después parcial. Empates: orden del PDF.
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

  /** Agrupa solo pares idénticos (misma droga y mismo producto) y cuenta cuántas veces aparecen. */
  function group(arr) {
    const m = new Map();
    for (const r of arr) {
      const k = r.d + '\u0001' + r.p;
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
    let out = '', open = false;
    chars.forEach((c, k) => {
      if (mark[k] !== open) { out += mark[k] ? '<mark>' : '</mark>'; open = mark[k]; }
      out += esc(c);
    });
    return out + (open ? '</mark>' : '');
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
    return `<tr>
      <td class="vtable__d" data-label="Droga">${drug}</td>
      <td class="vtable__p" data-label="Producto">${hl(r.p, hP)}</td>
      ${st.group ? `<td class="vtable__n" data-label="Veces"><span class="vtimes" title="Aparece ${n} ${n === 1 ? 'vez' : 'veces'} en el listado">×${n}</span></td>` : ''}
    </tr>`;
  }

  function appendNext() {
    if (shown >= list.length) return;
    const tbody = $('tbody', resultsEl);
    tbody.insertAdjacentHTML('beforeend', list.slice(shown, shown + PAGE).map(rowHTML).join(''));
    shown = Math.min(shown + PAGE, list.length);
    const left = list.length - shown;
    moreBtn.hidden = left <= 0;
    moreBtn.textContent = `Ver más · quedan ${fmt(left)}`;
  }

  function countText(total, uniq) {
    const g = st.group ? `${fmt(uniq)} ${uniq === 1 ? 'par único' : 'pares únicos'} · ` : '';
    if (st.comp !== null) return `${g}${fmt(total)} ${total === 1 ? 'producto' : 'productos'} con esta composición`;
    if (!toks.length) return `${g}${fmt(total)} registros en el vademécum`;
    return `${g}${fmt(total)} ${total === 1 ? 'coincidencia' : 'coincidencias'}`;
  }

  function search() {
    if (!rows) return;
    toks = st.comp === null ? tokens(st.q) : [];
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
    resultsEl.innerHTML = `<table class="vtable${st.group ? ' vtable--group' : ''}">
      <thead><tr><th scope="col">Droga</th><th scope="col">Producto</th>${st.group ? '<th scope="col" class="vtable__n">Veces</th>' : ''}</tr></thead>
      <tbody></tbody></table>`;
    appendNext();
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

  /* ---------------- Datos ---------------- */

  const listaActual = () => LISTAS.find(l => l.id === st.lista) || LISTAS[0];

  function ensureData() {
    const L = listaActual();
    if (cache[L.id]) { setLista(L); return Promise.resolve(); }
    if (loading) return loading;
    rows = null;
    showLoading();
    loading = fetch(L.archivo, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(j => {
        if (!Array.isArray(j.filas)) throw new Error('Formato inválido');
        cache[L.id] = { meta: j, rows: j.filas.map(([d, p], i) => prep(d ?? '', p ?? '', i)) };
        loading = null;
        setLista(L);
      })
      .catch(err => { loading = null; showError(); throw err; });
    return loading;
  }

  function setLista(L) {
    ({ rows, meta } = cache[L.id]);
    $('#vadeTitle').innerHTML = `Vademécum <em>${esc(L.nombre)}</em>`;
    document.title = `Vademécum ${L.nombre} · Red Farmako`;
    $('.vade__src', noteEl)?.remove();
    if (meta.generado) {
      const [y, m, d] = meta.generado.split('-').map(Number);
      const f = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
      noteEl.insertAdjacentHTML('beforeend', ` <span class="vade__src">Listado actualizado el ${esc(f)}.</span>`);
    }
  }

  // Selector de listado (solo si hay más de uno)
  if (LISTAS.length > 1) {
    $('.vade__head').insertAdjacentHTML('beforeend', `<label class="vade__lista"><span class="sr-only">Listado</span>
      <select id="vadeLista">${LISTAS.map(l => `<option value="${esc(l.id)}">${esc(l.nombre)}</option>`).join('')}</select></label>`);
    $('#vadeLista').addEventListener('change', e => {
      st.lista = e.target.value; st.comp = null;
      writeHash(); syncControls(); ensureData().then(search, () => {});
    });
  }

  /* ---------------- Dirección (#vademecum?q=…) ---------------- */

  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    st.lista = LISTAS.some(l => l.id === p.get('lista')) ? p.get('lista') : LISTAS[0].id;
    st.q = p.get('q') || '';
    st.mode = ['droga', 'producto'].includes(p.get('modo')) ? p.get('modo') : 'todos';
    st.comp = p.has('droga') ? p.get('droga') : null;
    st.group = p.get('agrupar') === '1';
  }

  function hashFor() {
    const p = new URLSearchParams();
    if (st.lista !== LISTAS[0].id) p.set('lista', st.lista);
    if (st.q) p.set('q', st.q);
    if (st.mode !== 'todos') p.set('modo', st.mode);
    if (st.comp !== null) p.set('droga', st.comp);
    if (st.group) p.set('agrupar', '1');
    const qs = p.toString();
    return qs ? '#' + qs : location.pathname + location.search;
  }

  // replaceState / pushState no disparan "hashchange": no se vuelve a dibujar dos veces.
  const writeHash = (push = false) => history[push ? 'pushState' : 'replaceState'](push ? { vadeComp: true } : null, '', hashFor());

  function syncControls() {
    if (input.value !== st.q) input.value = st.q;
    clearBtn.hidden = !st.q && st.comp === null;
    $$('input[name="vadeMode"]').forEach(r => { r.checked = r.value === st.mode; });
    groupChk.checked = st.group;
    if ($('#vadeLista')) $('#vadeLista').value = st.lista;
  }

  function route() {
    readHash();
    syncControls();
    ensureData().then(search, () => {});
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

  $$('input[name="vadeMode"]').forEach(r => r.addEventListener('change', () => {
    st.mode = r.value;
    writeHash();
    search();
  }));
  groupChk.addEventListener('change', () => { st.group = groupChk.checked; writeHash(); search(); });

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
    if (e.target.closest('[data-vade-clear]')) { st.mode = 'todos'; clearSearch(); return; }
    if (e.target.closest('[data-vade-retry]')) { ensureData().then(search, () => {}); }
  });

  moreBtn.addEventListener('click', appendNext);
  // Carga progresiva: al acercarse al final se agregan más filas solas.
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && !moreBtn.hidden) appendNext(); }, { rootMargin: '600px 0px' }).observe(moreBtn);
  }

  addEventListener('hashchange', route);
  route();
  if (matchMedia('(pointer: fine)').matches) input.focus();
})();
