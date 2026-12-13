'use strict';
/* =========================================================
   Kcal — gestion des calories (PWA, données locales)
   ========================================================= */
(() => {
  const STORE_KEY = 'kcal-app-v1';

  /* ---------- utilitaires ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.').replace(/[\s  ]/g, '')); return Number.isFinite(n) ? n : 0; };
  const fmt = (n, d = 0) => { const p = 10 ** d; const r = Math.round((n || 0) * p) / p; return (Object.is(r, -0) ? 0 : r).toLocaleString('fr-FR', { maximumFractionDigits: d }); };
  const fmtIn = n => String(Math.round((n || 0) * 100) / 100).replace('.', ',');
  const round1 = n => Math.round((n || 0) * 10) / 10;
  const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const pct = (v, g) => (g > 0 ? clamp((v / g) * 100, 0, 100) : v > 0 ? 100 : 0);
  const niceCeil = (v, s = 50) => Math.ceil(v / s) * s;

  const SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4a6 6 0 1 0 3.87 10.59l4.77 4.77 1.41-1.41-4.77-4.77A6 6 0 0 0 10 4zm0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8z"/></svg>';

  const MEALS = {
    matin: { label: 'Matin', short: 'Matin', icon: '☀️' },
    midi: { label: 'Midi', short: 'Midi', icon: '🍽️' },
    collation: { label: 'Collation 16h', short: '16h', icon: '🍎' },
    soir: { label: 'Soir', short: 'Soir', icon: '🌙' },
  };
  const DAY_TYPES = {
    repos: { label: 'Repos', icon: '😴' },
    prise: { label: 'Prise', icon: '💪' },
    regime: { label: 'Régime', icon: '🔥' },
  };
  const KIND_LABEL = { G: 'Glucidique', L: 'Lipidique', S: 'Sans glucides' };

  const DEFAULT_SETTINGS = {
    weight: 72,
    proteinPerKg: 2.2,
    baseKcal: 2100,
    deltaPrise: 500,   // + kcal
    deltaRegime: 250,  // − kcal
    split4: { matin: 30, midi: 25, collation: 20 }, // soir = reste
    split3: { matin: 35, midi: 35 },                // soir = reste
    fatPctG: 15,     // % des kcal d'un repas glucidique apportés par les lipides
    carbPctL: 5,     // % des kcal d'un repas lipidique apportés par les glucides
    carbPctSoir: 0,  // % des kcal du soir apportés par les glucides
  };

  /* ---------- stockage ---------- */
  function seedFoods() {
    return (window.SEED_FOODS || []).map(([name, kcal, c, p, f, per, star]) => ({
      id: uid(), name, kcal, c, p, f, per, unit: per <= 2 ? 'pc' : 'g', fav: star === '★',
    }));
  }
  function freshState() {
    return { v: 1, settings: structuredClone(DEFAULT_SETTINGS), foods: seedFoods(), days: {}, recents: [], lastQty: {}, lastConfig: null };
  }
  function normalizeState(s) {
    if (!s || typeof s !== 'object' || !Array.isArray(s.foods)) return null;
    const d = structuredClone(DEFAULT_SETTINGS);
    s.settings = { ...d, ...(s.settings || {}) };
    s.settings.split4 = { ...d.split4, ...(s.settings.split4 || {}) };
    s.settings.split3 = { ...d.split3, ...(s.settings.split3 || {}) };
    s.days = s.days || {};
    s.recents = s.recents || [];
    s.lastQty = s.lastQty || {};
    s.v = 1;
    return s;
  }
  function load() {
    try { const s = normalizeState(JSON.parse(localStorage.getItem(STORE_KEY))); if (s) return s; } catch (e) { /* ignore */ }
    return freshState();
  }
  let S = load();
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); }
    catch (e) { toast('⚠️ Sauvegarde impossible (stockage plein ?)'); }
  }
  const foodById = id => S.foods.find(f => f.id === id);

  /* ---------- dates ---------- */
  const pad = n => String(n).padStart(2, '0');
  const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dateOf = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (k, n) => { const d = dateOf(k); d.setDate(d.getDate() + n); return keyOf(d); };
  const todayKey = () => keyOf(new Date());
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  function dateLabel(k) {
    const t = todayKey();
    if (k === t) return "Aujourd'hui";
    if (k === addDays(t, -1)) return 'Hier';
    if (k === addDays(t, 1)) return 'Demain';
    return cap(dateOf(k).toLocaleDateString('fr-FR', { weekday: 'long' }));
  }
  const dateSub = k => dateOf(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  /* ---------- état d'interface ---------- */
  const ui = { tab: 'day', date: todayKey(), lastToday: todayKey(), cfgOpen: null, foodsQuery: '', foodsFilter: 'all', pickerFilter: null };

  /* ---------- journée ---------- */
  function blankDay() {
    const c = S.lastConfig || { type: 'repos', meals: 4, kinds: { matin: 'G', midi: 'L', collation: 'L' } };
    return { type: c.type, meals: c.meals, kinds: { ...c.kinds }, adjust: 0, targets: {}, entries: { matin: [], midi: [], collation: [], soir: [] } };
  }
  const getDay = (k = ui.date) => S.days[k] || blankDay();
  function editDay(fn, k = ui.date) {
    const d = S.days[k] || (S.days[k] = blankDay());
    fn(d);
    S.lastConfig = { type: d.type, meals: d.meals, kinds: { ...d.kinds } };
    save();
    render();
  }

  /* ---------- calculs ---------- */
  function kcalForType(t) {
    const st = S.settings;
    return st.baseKcal + (t === 'prise' ? st.deltaPrise : t === 'regime' ? -st.deltaRegime : 0);
  }
  const dayKcal = d => Math.round(kcalForType(d.type) + (d.adjust || 0));
  const mealOrder = d => (d.meals === 3 ? ['matin', 'midi', 'soir'] : ['matin', 'midi', 'collation', 'soir']);
  const kindOf = (d, m) => (m === 'soir' ? 'S' : d.kinds[m] === 'L' ? 'L' : 'G');

  // Répartit les kcal d'un repas en macros selon son type.
  function macroSplit(K, p, kind) {
    const st = S.settings;
    K = Math.max(0, K);
    p = clamp(p, 0, K / 4);
    let c, f;
    if (kind === 'G') {
      f = (K * st.fatPctG) / 100 / 9;
      c = (K - 4 * p - 9 * f) / 4;
      if (c < 0) { c = 0; f = Math.max(0, (K - 4 * p) / 9); }
    } else {
      c = (K * (kind === 'L' ? st.carbPctL : st.carbPctSoir)) / 100 / 4;
      f = (K - 4 * p - 4 * c) / 9;
      if (f < 0) { f = 0; c = Math.max(0, (K - 4 * p) / 4); }
    }
    return { k: K, p, c, f };
  }
  const sumEntries = list => list.reduce((a, e) => ({ k: a.k + e.q * e.k, c: a.c + e.q * e.c, p: a.p + e.q * e.p, f: a.f + e.q * e.f }), { k: 0, c: 0, p: 0, f: 0 });

  function compute(d) {
    const st = S.settings;
    const T = dayKcal(d);
    const P = st.weight * st.proteinPerKg;
    const order = mealOrder(d);
    const split = d.meals === 3 ? st.split3 : st.split4;
    const M = {};
    let sumK = 0, sumP = 0;
    for (const m of order) {
      if (m === 'soir') continue;
      const def = Math.round((T * (split[m] || 0)) / 100);
      const K = d.targets && d.targets[m] != null ? d.targets[m] : def;
      const pm = T > 0 ? (P * K) / T : 0;
      sumK += K; sumP += pm;
      const kind = kindOf(d, m);
      M[m] = { kind, def, planned: macroSplit(K, pm, kind) };
    }
    M.soir = { kind: 'S', planned: macroSplit(T - sumK, P - sumP, 'S') };
    M.soir.def = M.soir.planned.k;

    // Le soir = tampon : objectif du jour − (mangé, ou prévu si rien saisi) des autres repas
    let effK = 0, effP = 0;
    for (const m of order) {
      const list = d.entries[m] || [];
      M[m].logged = sumEntries(list);
      M[m].count = list.length;
      if (m !== 'soir') {
        const src = M[m].count ? M[m].logged : M[m].planned;
        M[m].used = M[m].count ? 'logged' : 'planned';
        effK += src.k; effP += src.p;
        M[m].target = M[m].planned;
      }
    }
    M.soir.rawK = T - effK;
    // Protéines du soir : jamais moins que prévu (on rattrape si la journée en manque) ;
    // l'ajustement des kcal se fait sur les lipides.
    M.soir.target = macroSplit(T - effK, Math.max(M.soir.planned.p, P - effP), 'S');

    const logged = order.reduce((a, m) => ({ k: a.k + M[m].logged.k, c: a.c + M[m].logged.c, p: a.p + M[m].logged.p, f: a.f + M[m].logged.f }), { k: 0, c: 0, p: 0, f: 0 });
    const goal = { k: T, p: P, c: order.reduce((a, m) => a + M[m].planned.c, 0), f: order.reduce((a, m) => a + M[m].planned.f, 0) };
    return { T, P, order, M, logged, goal };
  }

  /* ---------- aliments ---------- */
  const perUnit = f => { const r = f.per || 1; return { k: f.kcal / r, c: f.c / r, p: f.p / r, f: f.f / r }; };
  const perLabel = f => (f.unit === 'pc' ? (f.per === 1 ? 'pièce' : `${fmt(f.per, 1)} pièces`) : `${fmt(f.per)} g`);
  const fmtQty = (q, unit) => (unit === 'pc' ? `×${fmt(q, 2)}` : `${fmt(q)} g`);
  const roundQ = (v, isPc) => Math.max(0, isPc ? Math.round(v * 2) / 2 : Math.round(v));
  const defaultQty = f => (f.unit === 'pc' ? 1 : f.per || 100);
  function foodCat(f) {
    const pk = f.p * 4, ck = f.c * 4, fk = f.f * 9, tot = pk + ck + fk;
    if (!tot) return '';
    if (pk / tot >= 0.4) return 'P';
    return ck >= fk ? 'C' : 'F';
  }
  function flagFor(f, kind) {
    const tot = f.p * 4 + f.c * 4 + f.f * 9;
    if (!tot || !kind) return null;
    if ((kind === 'L' || kind === 'S') && (f.c * 4) / tot >= 0.4 && (f.unit === 'pc' || (f.c / f.per) * 100 >= 8)) return { cls: 'c', label: 'Glucides' };
    if (kind === 'G' && (f.f * 9) / tot >= 0.6 && (f.unit === 'pc' || (f.kcal / f.per) * 100 > 150)) return { cls: 'f', label: 'Gras' };
    return null;
  }
  function foodIssue(f) {
    if (!(f.kcal > 0) || /^calories/i.test(f.name)) return null;
    const calc = f.p * 4 + f.c * 4 + f.f * 9;
    if (calc === 0) return 'Macros manquantes';
    const diff = Math.abs(calc - f.kcal);
    if (diff / f.kcal > 0.25 && diff > 20) return `Macros = ${fmt(calc)} kcal ≠ ${fmt(f.kcal)} kcal`;
    return null;
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'fr');
  function macroStrip(f) {
    const pk = f.p * 4, ck = f.c * 4, fk = f.f * 9;
    if (pk + ck + fk <= 0) return '<span class="macro-strip"></span>';
    return `<span class="macro-strip"><i class="p" style="flex:${pk}"></i><i class="c" style="flex:${ck}"></i><i class="f" style="flex:${fk}"></i></span>`;
  }

  /* ---------- recettes ---------- */
  function recipeRaw(r) {
    const t = { k: 0, c: 0, p: 0, f: 0, w: 0 };
    for (const it of r.items) {
      const fd = foodById(it.fid);
      if (!fd) continue;
      const pu = perUnit(fd);
      t.k += it.q * pu.k; t.c += it.q * pu.c; t.p += it.q * pu.p; t.f += it.q * pu.f;
      if (fd.unit === 'g') t.w += it.q;
    }
    return t;
  }
  function applyRecipe(dr) {
    const r = dr.recipe;
    const t = recipeRaw(r);
    if (r.mode === 'portions') {
      const n = r.total > 0 ? r.total : 1;
      Object.assign(dr, { unit: 'pc', per: 1, kcal: round1(t.k / n), c: round1(t.c / n), p: round1(t.p / n), f: round1(t.f / n) });
    } else {
      const w = r.total > 0 ? r.total : t.w || 100;
      Object.assign(dr, { unit: 'g', per: 100, kcal: round1((t.k * 100) / w), c: round1((t.c * 100) / w), p: round1((t.p * 100) / w), f: round1((t.f * 100) / w) });
    }
    return t;
  }

  /* =========================================================
     Rendu principal
     ========================================================= */
  function render() {
    const v = $('#view');
    v.innerHTML = ui.tab === 'day' ? viewDay() : ui.tab === 'foods' ? viewFoods() : viewSettings();
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === ui.tab));
    if (ui.tab === 'foods') bindFoods();
    if (ui.tab === 'settings') bindSettings();
  }
  function refreshAll() {
    render();
    stack.forEach(s => s.refresh && s.refresh());
  }

  /* ---------- Vue Journée ---------- */
  function viewDay() {
    const d = getDay();
    const R = compute(d);
    const hasEntries = R.order.some(m => R.M[m].count);
    const cfgOpen = ui.cfgOpen ?? !hasEntries;
    return `
      <header class="topbar">
        <button class="icon-btn" data-act="day-prev" aria-label="Jour précédent">‹</button>
        <button class="date-btn" data-act="day-today"><span class="date-main">${dateLabel(ui.date)}</span><span class="date-sub">${dateSub(ui.date)}</span></button>
        <button class="icon-btn" data-act="day-next" aria-label="Jour suivant">›</button>
      </header>
      ${summaryCard(R)}
      ${configCard(d, cfgOpen)}
      ${R.order.map(m => mealCard(m, d, R)).join('')}
      ${d.meals === 3 && (d.entries.collation || []).length ? `<p class="about">La collation contient ${d.entries.collation.length} aliment(s), non comptés en mode 3 repas.</p>` : ''}
    `;
  }

  const macroLine = (k, label, v, goal) => `
    <div class="macro-line">
      <div class="lbl"><span><i class="dot ${k}"></i>${label}</span><span><b class="num">${fmt(v)}</b> / ${fmt(goal)} g</span></div>
      <div class="bar ${k}"><i style="width:${pct(v, goal)}%"></i></div>
    </div>`;

  function summaryCard(R) {
    const eaten = R.logged.k, rem = R.T - eaten, over = rem < -0.5;
    const C = 2 * Math.PI * 52;
    const frac = clamp(eaten / (R.T || 1), 0, 1);
    return `
      <section class="card summary">
        <div class="ring ${over ? 'over' : ''}">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7a59"/><stop offset="1" stop-color="#ffb36b"/></linearGradient></defs>
            <circle class="track" cx="60" cy="60" r="52" fill="none" stroke-width="12"/>
            <circle class="val" cx="60" cy="60" r="52" fill="none" stroke-width="12" stroke-linecap="round"
              stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}" style="opacity:${eaten > 0 ? 1 : 0}"/>
          </svg>
          <div class="ring-center"><b class="num">${fmt(Math.abs(rem))}</b><span>${over ? 'kcal en trop' : 'kcal restantes'}</span></div>
        </div>
        <div class="sum-side">
          <div class="sum-kcal"><span>Mangé <b class="num">${fmt(eaten)}</b></span><span>Objectif <b class="num">${fmt(R.T)}</b></span></div>
          ${macroLine('p', 'Protéines', R.logged.p, R.goal.p)}
          ${macroLine('c', 'Glucides', R.logged.c, R.goal.c)}
          ${macroLine('f', 'Lipides', R.logged.f, R.goal.f)}
        </div>
      </section>`;
  }

  function configCard(d, open) {
    const nonSoir = mealOrder(d).filter(m => m !== 'soir');
    const adj = d.adjust || 0;
    const chips = nonSoir.map(m => `<span class="${d.kinds[m] === 'L' ? 'l' : 'g'}">${MEALS[m].short} ${d.kinds[m] === 'L' ? 'L' : 'G'}</span>`).join('');
    return `
      <section class="card config ${open ? '' : 'collapsed'}">
        <button class="cfg-head" data-act="cfg-toggle" aria-expanded="${open}">
          <div>
            <h3>Configuration du jour</h3>
            <div class="cfg-summary">
              <span>${DAY_TYPES[d.type].icon} ${DAY_TYPES[d.type].label}${adj ? ` ${adj > 0 ? '+' : '−'}${Math.abs(adj)}` : ''}</span>
              <span>${d.meals} repas</span>${chips}
            </div>
          </div>
          <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5z"/></svg>
        </button>
        <div class="cfg-body">
          <div>
            <span class="cfg-label">Type de journée</span>
            <div class="seg daytype">
              ${Object.entries(DAY_TYPES).map(([k, t]) => `<button class="${d.type === k ? 'on' : ''}" data-act="set-type" data-v="${k}">${t.icon} ${t.label}<small class="num">${fmt(kcalForType(k))} kcal</small></button>`).join('')}
            </div>
          </div>
          <div class="cfg-two">
            <div>
              <span class="cfg-label">Repas</span>
              <div class="seg">${[3, 4].map(n => `<button class="${d.meals === n ? 'on' : ''}" data-act="set-meals" data-v="${n}">${n} repas</button>`).join('')}</div>
            </div>
            <div>
              <span class="cfg-label">Ajustement</span>
              <div class="stepper">
                <button data-act="adj-day" data-v="-50" aria-label="Moins 50 kcal">−</button>
                <span class="num">${adj > 0 ? '+' : adj < 0 ? '−' : ''}${Math.abs(adj)}</span>
                <button data-act="adj-day" data-v="50" aria-label="Plus 50 kcal">+</button>
              </div>
            </div>
          </div>
          <div>
            <span class="cfg-label">Type de repas</span>
            <div class="kind-rows">
              ${nonSoir.map(m => `
                <div class="kind-row">
                  <span>${MEALS[m].icon} ${MEALS[m].short}</span>
                  <div class="seg kind">
                    <button class="g ${d.kinds[m] !== 'L' ? 'on' : ''}" data-act="set-kind" data-meal="${m}" data-v="G">🍞 Glucidique</button>
                    <button class="l ${d.kinds[m] === 'L' ? 'on' : ''}" data-act="set-kind" data-meal="${m}" data-v="L">🥑 Lipidique</button>
                  </div>
                </div>`).join('')}
              <div class="kind-row"><span>🌙 Soir</span><div class="soir-pill">Sans glucides · s'ajuste au reste</div></div>
            </div>
          </div>
        </div>
      </section>`;
  }

  function findCopySource(m) {
    for (let i = 1; i <= 14; i++) {
      const k = addDays(ui.date, -i);
      const d = S.days[k];
      if (d && d.entries[m] && d.entries[m].length) return k;
    }
    return null;
  }
  function copyLabel(k) {
    if (k === addDays(ui.date, -1)) return 'Comme hier';
    return 'Comme ' + dateOf(k).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' });
  }

  function mealCard(m, d, R) {
    const x = R.M[m], kind = x.kind, t = x.target, lg = x.logged;
    const over = lg.k > t.k + 1;
    const entries = d.entries[m] || [];
    const badge = m === 'soir'
      ? '<span class="kind-badge s">Sans glucides</span>'
      : `<button class="kind-badge ${kind.toLowerCase()}" data-act="flip-kind" data-meal="${m}">${KIND_LABEL[kind]}</button>`;
    let note = '';
    if (m === 'soir') {
      const diff = Math.round(x.target.k - x.planned.k);
      if (x.rawK <= 0) note = `<div class="buffer-note bad">⚠️ Objectif du jour déjà atteint${x.rawK < -0.5 ? ` (+${fmt(-x.rawK)} kcal)` : ''} : soir très léger ou à sauter.</div>`;
      else if (Math.abs(diff) >= 5) note = `<div class="buffer-note" data-act="meal-target" data-meal="soir">⚖️ Ajusté selon ta journée : prévu ${fmt(x.planned.k)} → <b>${fmt(x.target.k)} kcal</b> (${diff > 0 ? '+' : '−'}${fmt(Math.abs(diff))})</div>`;
    }
    const order = kind === 'G' ? ['p', 'c', 'f'] : ['p', 'f', 'c'];
    const L = { p: 'P', c: 'G', f: 'L' };
    const macros = order.map(key => {
      const warn = (key === 'c' && kind !== 'G' && lg.c > t.c + 5) || (key === 'f' && kind === 'G' && lg.f > t.f + 5);
      return `<span class="${warn ? 'warn' : ''}"><i class="dot ${key}"></i>${L[key]} <b class="num">${fmt(lg[key])}</b>/${fmt(t[key])} g</span>`;
    }).join('');
    const copySrc = !entries.length ? findCopySource(m) : null;
    return `
      <section class="card meal kind-${kind}" data-meal="${m}">
        <div class="meal-head">
          <div class="meal-title"><span class="meal-icon">${MEALS[m].icon}</span><div><h3>${MEALS[m].label}</h3>${badge}</div></div>
          <button class="meal-kcal ${over ? 'over' : ''}" data-act="meal-target" data-meal="${m}">
            <b class="num">${fmt(lg.k)}</b><span class="num">/ ${fmt(t.k)} kcal</span>
          </button>
        </div>
        <div class="bar ${over ? 'over' : ''}"><i style="width:${pct(lg.k, t.k)}%"></i></div>
        <div class="meal-macros">${macros}</div>
        ${note}
        ${entries.length ? `<ul class="entries">${entries.map(e => `
          <li class="entry" role="button" tabindex="0" data-act="edit-entry" data-meal="${m}" data-id="${e.id}">
            <span class="e-name">${esc(e.name)}</span><span class="e-qty num">${fmtQty(e.q, e.unit)}</span><span class="e-kcal num">${fmt(e.q * e.k)}</span>
          </li>`).join('')}</ul>` : ''}
        <div class="meal-actions">
          <button class="btn-add" data-act="add-food" data-meal="${m}"><span>+</span> Ajouter</button>
          ${copySrc ? `<button class="btn-copy" data-act="copy-meal" data-meal="${m}" data-from="${copySrc}">↺ ${copyLabel(copySrc)}</button>` : ''}
        </div>
      </section>`;
  }

  /* ---------- Vue Aliments ---------- */
  function foodsFiltered() {
    let list = S.foods.slice();
    const q = norm(ui.foodsQuery.trim());
    if (q) { const w = q.split(/\s+/); list = list.filter(f => w.every(x => norm(f.name).includes(x))); }
    if (ui.foodsFilter === 'fav') list = list.filter(f => f.fav);
    if (ui.foodsFilter === 'recipe') list = list.filter(f => f.recipe);
    if (ui.foodsFilter === 'check') list = list.filter(f => foodIssue(f));
    return list.sort(byName);
  }
  function foodListHtml() {
    const list = foodsFiltered();
    if (!list.length) return `<li class="empty">Aucun aliment.<br><button class="btn small" data-act="new-food">+ Créer un aliment</button></li>`;
    return list.map(f => {
      const issue = foodIssue(f);
      return `<li><button class="food-row" data-act="edit-food" data-fid="${f.id}">
        <div style="min-width:0">
          <div class="fr-name">${f.fav ? '<span class="star">★</span>' : ''}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</span>${f.recipe ? '<span class="tag-recipe">Recette</span>' : ''}${issue ? '<span class="warn-ico" title="' + esc(issue) + '">⚠️</span>' : ''}</div>
          <div class="fr-sub num">P ${fmt(f.p, 1)} · G ${fmt(f.c, 1)} · L ${fmt(f.f, 1)} — ${perLabel(f)}</div>
          ${issue ? `<div class="fr-sub" style="color:var(--danger)">${esc(issue)}</div>` : ''}
        </div>
        <div class="fr-kcal num">${fmt(f.kcal)}<small>kcal</small></div>
      </button></li>`;
    }).join('');
  }
  function viewFoods() {
    const nCheck = S.foods.filter(foodIssue).length;
    const filters = [['all', 'Tous'], ['fav', '⭐ Favoris'], ['recipe', '🍲 Recettes'], ['check', `⚠️ À vérifier${nCheck ? ' (' + nCheck + ')' : ''}`]];
    return `
      <div class="page-head"><h1>Aliments</h1><span class="count">${S.foods.length}</span></div>
      <div class="sticky-tools">
        <label class="search">${SEARCH_ICON}<input id="foods-q" type="search" placeholder="Rechercher un aliment…" autocomplete="off" value="${esc(ui.foodsQuery)}"></label>
        <div class="chips">${filters.map(([k, l]) => `<button class="chip ${ui.foodsFilter === k ? 'on' : ''}" data-act="foods-filter" data-v="${k}">${l}</button>`).join('')}</div>
      </div>
      <ul class="food-list" id="food-list">${foodListHtml()}</ul>
      <button class="fab" data-act="new-food" aria-label="Nouvel aliment">+</button>`;
  }
  function bindFoods() {
    const inp = $('#foods-q');
    inp.addEventListener('input', () => { ui.foodsQuery = inp.value; $('#food-list').innerHTML = foodListHtml(); });
  }

  /* ---------- Vue Réglages ---------- */
  const getPath = (o, p) => p.split('.').reduce((a, k) => a && a[k], o);
  const setPath = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
  const field = (path, label, unit, sub = '') => `
    <div class="field">
      <label for="s-${path}">${label}${sub ? `<small>${sub}</small>` : ''}</label>
      <div class="input-u"><input id="s-${path}" inputmode="decimal" data-set="${path}" value="${fmtIn(getPath(S.settings, path))}"><span>${unit}</span></div>
    </div>`;
  function viewSettings() {
    return `
      <div class="page-head"><h1>Réglages</h1></div>
      <section class="card set-group">
        <h2>Profil</h2>
        ${field('weight', 'Poids', 'kg')}
        ${field('proteinPerKg', 'Protéines', 'g/kg')}
        <div class="calc-line" id="calc-prot"></div>
      </section>
      <section class="card set-group">
        <h2>Objectif calorique</h2>
        <p class="hint">Les 3 types de journée se basent sur ta maintenance.</p>
        ${field('baseKcal', '😴 Repos', 'kcal', 'Maintenance')}
        ${field('deltaPrise', '💪 Prise', '+ kcal')}
        ${field('deltaRegime', '🔥 Régime', '− kcal')}
        <div class="calc-line" id="calc-kcal"></div>
      </section>
      <section class="card set-group">
        <h2>Répartition — 4 repas</h2>
        <p class="hint">% des kcal du jour. Le soir prend le reste et sert de tampon.</p>
        ${field('split4.matin', '☀️ Matin', '%')}
        ${field('split4.midi', '🍽️ Midi', '%')}
        ${field('split4.collation', '🍎 Collation 16h', '%')}
        <div class="calc-line" id="calc-s4"></div>
      </section>
      <section class="card set-group">
        <h2>Répartition — 3 repas</h2>
        ${field('split3.matin', '☀️ Matin', '%')}
        ${field('split3.midi', '🍽️ Midi', '%')}
        <div class="calc-line" id="calc-s3"></div>
      </section>
      <section class="card set-group">
        <h2>Macros par type de repas</h2>
        <p class="hint">Les protéines sont réparties au prorata des kcal de chaque repas. Le reste est complété en glucides ou en lipides selon le type.</p>
        ${field('fatPctG', '🍞 Repas glucidique', '% lip.', 'Part des kcal en lipides')}
        ${field('carbPctL', '🥑 Repas lipidique', '% gluc.', 'Part des kcal en glucides')}
        ${field('carbPctSoir', '🌙 Soir', '% gluc.', 'Part des kcal en glucides')}
      </section>
      <section class="card set-group">
        <h2>Données</h2>
        <p class="hint">Tout est stocké sur ce téléphone. Fais une sauvegarde de temps en temps (Drive, mail…).</p>
        <div class="set-actions">
          <button class="btn block" data-act="export">⬇️ Exporter une sauvegarde</button>
          <button class="btn block" data-act="import">⬆️ Importer une sauvegarde</button>
          <button class="btn block danger" data-act="reset-foods">Réinitialiser la base d'aliments</button>
        </div>
        <input type="file" id="import-file" accept="application/json,.json" hidden>
      </section>
      <p class="about">Kcal · v1 · ${S.foods.length} aliments · ${Object.keys(S.days).length} jours enregistrés</p>`;
  }
  function updateSettingsCalcs() {
    const st = S.settings;
    const set = (id, html, bad) => { const el = $('#' + id); if (el) { el.innerHTML = html; el.classList.toggle('bad', !!bad); } };
    set('calc-prot', `<span>Protéines / jour</span><b class="num">${fmt(st.weight * st.proteinPerKg)} g</b>`);
    set('calc-kcal', `<span>😴 <b>${fmt(kcalForType('repos'))}</b></span><span>💪 <b>${fmt(kcalForType('prise'))}</b></span><span>🔥 <b>${fmt(kcalForType('regime'))}</b></span>`);
    const s4 = 100 - st.split4.matin - st.split4.midi - st.split4.collation;
    set('calc-s4', `<span>🌙 Soir (reste)</span><b class="num">${fmt(s4, 1)} %</b>`, s4 < 0);
    const s3 = 100 - st.split3.matin - st.split3.midi;
    set('calc-s3', `<span>🌙 Soir (reste)</span><b class="num">${fmt(s3, 1)} %</b>`, s3 < 0);
  }
  function bindSettings() {
    updateSettingsCalcs();
    $$('[data-set]').forEach(inp => {
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('input', () => {
        setPath(S.settings, inp.dataset.set, num(inp.value));
        save();
        updateSettingsCalcs();
      });
    });
    $('#import-file').addEventListener('change', e => importFile(e.target.files[0]));
  }
  async function exportData() {
    const name = `kcal-sauvegarde-${todayKey()}.json`;
    const blob = new Blob([JSON.stringify(S)], { type: 'application/json' });
    try {
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Sauvegarde Kcal' });
        return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function importFile(file) {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      let s = null;
      try { s = normalizeState(JSON.parse(r.result)); } catch (e) { /* ignore */ }
      if (!s) return toast('⚠️ Fichier de sauvegarde invalide');
      if (!confirm(`Remplacer toutes les données actuelles par cette sauvegarde ?\n(${s.foods.length} aliments, ${Object.keys(s.days).length} jours)`)) return;
      S = s; save(); refreshAll(); toast('✓ Sauvegarde importée');
    };
    r.readAsText(file);
  }

  /* =========================================================
     Feuilles (bottom sheets) + bouton retour Android
     ========================================================= */
  const stack = [];
  function openSheet({ html, full = false, onAction, onClose }) {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    wrap.innerHTML = `<div class="sheet-backdrop"></div><div class="sheet ${full ? 'full' : ''}" role="dialog" aria-modal="true"><div class="sheet-grip"></div>${html}</div>`;
    $('#sheets').appendChild(wrap);
    const sh = { wrap, el: wrap.querySelector('.sheet'), onClose };
    stack.push(sh);
    history.pushState({ depth: stack.length }, '');
    wrap.querySelector('.sheet-backdrop').addEventListener('click', () => closeSheet());
    wrap.addEventListener('click', e => {
      const t = e.target.closest('[data-act]');
      if (!t || !wrap.contains(t)) return;
      if (t.dataset.act === 'close') return closeSheet();
      onAction && onAction(t.dataset.act, t, e);
    });
    void wrap.offsetHeight; // force le layout pour lancer l'animation d'ouverture
    wrap.classList.add('open');
    return sh;
  }
  function closeSheet(n = 1) {
    if (!stack.length) return;
    history.go(-Math.min(n, stack.length));
  }
  function removeTop() {
    const sh = stack.pop();
    if (!sh) return;
    sh.wrap.classList.remove('open');
    setTimeout(() => sh.wrap.remove(), 280);
    sh.onClose && sh.onClose();
  }
  window.addEventListener('popstate', e => {
    const depth = (e.state && e.state.depth) || 0;
    while (stack.length > depth) removeTop();
  });

  /* ---------- Feuille : choix d'un aliment ---------- */
  function openPicker(ctx) {
    // ctx: { mode: 'meal', meal } | { mode: 'recipe', excludeId, onPick(food, q) }
    const isMeal = ctx.mode === 'meal';
    const hasFav = S.foods.some(f => f.fav);
    const st = { q: '', filter: ui.pickerFilter || (hasFav ? 'fav' : 'all'), added: 0 };
    const filters = [['fav', '⭐ Favoris'], ['recent', '🕘 Récents'], ['all', 'Tous'], ['P', 'Protéines'], ['C', 'Glucides'], ['F', 'Lipides']];
    if (S.foods.some(f => f.recipe)) filters.push(['R', '🍲 Recettes']);
    const sh = openSheet({
      full: true,
      html: `
        <div class="sheet-head"><div class="titles pk-titles"></div><span class="pk-close"></span></div>
        <div class="picker-tools">
          <label class="search">${SEARCH_ICON}<input type="search" placeholder="Rechercher un aliment…" autocomplete="off" enterkeyhint="search"><button class="clear" data-act="clear" hidden aria-label="Effacer">✕</button></label>
          <div class="chips">${filters.map(([k, l]) => `<button class="chip" data-act="filter" data-v="${k}">${l}</button>`).join('')}</div>
        </div>
        <div class="sheet-body"><div class="food-grid"></div></div>`,
      onAction(act, t) {
        if (act === 'filter') { st.filter = ui.pickerFilter = t.dataset.v; st.q = ''; input.value = ''; update(); sh.el.querySelector('.sheet-body').scrollTop = 0; }
        else if (act === 'clear') { st.q = ''; input.value = ''; update(); }
        else if (act === 'pick') {
          const food = foodById(t.dataset.fid);
          if (!food) return;
          if (isMeal) openQtySheet({ mode: 'meal', meal: ctx.meal, food, onAdded: () => { st.added++; update(); } });
          else openQtySheet({ mode: 'recipe', food, onDone: q => { ctx.onPick(food, q); closeSheet(2); } });
        } else if (act === 'new-food') openFoodEditor(null, { name: st.q });
      },
    });
    const input = sh.el.querySelector('input[type=search]');
    const grid = sh.el.querySelector('.food-grid');
    input.addEventListener('input', () => { st.q = input.value; update(); });

    function list() {
      let L = S.foods.filter(f => f.id !== ctx.excludeId);
      const q = norm(st.q.trim());
      if (q) {
        const w = q.split(/\s+/);
        L = L.filter(f => w.every(x => norm(f.name).includes(x)));
        return L.sort((a, b) => (norm(b.name).startsWith(q) - norm(a.name).startsWith(q)) || (b.fav - a.fav) || byName(a, b));
      }
      if (st.filter === 'recent') return S.recents.map(foodById).filter(f => f && f.id !== ctx.excludeId);
      if (st.filter === 'fav') L = L.filter(f => f.fav);
      else if (st.filter === 'R') L = L.filter(f => f.recipe);
      else if (['P', 'C', 'F'].includes(st.filter)) L = L.filter(f => foodCat(f) === st.filter);
      L.sort(byName);
      if (kind) L.sort((a, b) => !!flagFor(a, kind) - !!flagFor(b, kind));
      return L;
    }
    let kind = null;
    function update() {
      // en-tête
      if (isMeal) {
        const R = compute(getDay());
        const x = R.M[ctx.meal];
        kind = x.kind;
        const rem = x.target.k - x.logged.k, remP = x.target.p - x.logged.p;
        sh.el.querySelector('.pk-titles').innerHTML = `<h2>${MEALS[ctx.meal].icon} ${MEALS[ctx.meal].label} · ${KIND_LABEL[kind]}</h2>
          <div class="sub num">${rem >= 0 ? `Reste <b>${fmt(rem)}</b> kcal` : `<b style="color:var(--danger)">+${fmt(-rem)}</b> kcal en trop`} · P ${fmt(Math.max(0, remP))} g à prendre</div>`;
        sh.el.querySelector('.pk-close').innerHTML = st.added
          ? `<button class="btn small primary" data-act="close">✓ Fini</button>`
          : `<button class="icon-btn" data-act="close" aria-label="Fermer">✕</button>`;
      } else {
        sh.el.querySelector('.pk-titles').innerHTML = '<h2>🍲 Ajouter un ingrédient</h2>';
        sh.el.querySelector('.pk-close').innerHTML = '<button class="icon-btn" data-act="close" aria-label="Fermer">✕</button>';
      }
      $$('.chip[data-act=filter]', sh.el).forEach(c => c.classList.toggle('on', !st.q && c.dataset.v === st.filter));
      sh.el.querySelector('.clear').hidden = !st.q;
      // grille
      const L = list();
      if (!L.length) {
        grid.innerHTML = `<div class="empty" style="grid-column:1/-1">${st.q ? `Aucun résultat pour « ${esc(st.q)} ».` : st.filter === 'fav' ? 'Aucun favori pour l\'instant.<br>Touche ☆ sur un aliment pour l\'ajouter.' : st.filter === 'recent' ? 'Aucun aliment récent.' : 'Aucun aliment.'}
          <br><button class="btn small" data-act="new-food">+ Créer ${st.q ? '« ' + esc(st.q) + ' »' : 'un aliment'}</button></div>`;
        return;
      }
      grid.innerHTML = L.map(f => {
        const fl = isMeal ? flagFor(f, kind) : null;
        return `<button class="food-tile" data-act="pick" data-fid="${f.id}">
          ${fl ? `<span class="ft-flag ${fl.cls}">${fl.label}</span>` : ''}
          ${f.fav ? '<span class="ft-star">★</span>' : ''}
          <span class="ft-name">${esc(f.name)}</span>
          <span style="display:grid;gap:6px"><span class="ft-kcal"><b class="num">${fmt(f.kcal)}</b> kcal · ${perLabel(f)}</span>${macroStrip(f)}</span>
        </button>`;
      }).join('');
    }
    sh.refresh = update;
    update();
  }

  /* ---------- Feuille : quantité ---------- */
  function openQtySheet(ctx) {
    // ctx: { mode:'meal', meal, food?, entryId?, onAdded? } | { mode:'recipe', food, q?, onDone(q), onDelete? }
    const isMeal = ctx.mode === 'meal';
    let entry = null, food = ctx.food, q;
    if (isMeal && ctx.entryId) {
      entry = (getDay().entries[ctx.meal] || []).find(e => e.id === ctx.entryId);
      if (!entry) return;
      food = foodById(entry.fid) || { id: entry.fid, name: entry.name, unit: entry.unit, per: 1, kcal: entry.k, c: entry.c, p: entry.p, f: entry.f, ghost: true };
      q = entry.q;
    } else {
      q = ctx.q ?? S.lastQty[food.id] ?? defaultQty(food);
    }
    const pu = perUnit(food);
    const isPc = food.unit === 'pc';

    let base = null, tgt = null, kind = null;
    const fills = [];
    if (isMeal) {
      const x = compute(getDay()).M[ctx.meal];
      tgt = x.target; kind = x.kind;
      base = { ...x.logged };
      if (entry) for (const k of ['k', 'c', 'p', 'f']) base[k] -= entry.q * entry[k];
      // "Compléter" : quantité qui amène le repas pile à sa cible (kcal, ou macro dominante de l'aliment)
      const share = { k: 1, p: (pu.p * 4) / (pu.k || 1), c: (pu.c * 4) / (pu.k || 1), f: (pu.f * 9) / (pu.k || 1) };
      const add = (key, label) => { if (pu[key] > 0 && share[key] >= 0.25) fills.push({ key, label, q: roundQ((tgt[key] - base[key]) / pu[key], isPc) }); };
      add('k', 'kcal');
      add('p', 'Protéines');
      if (kind === 'G') add('c', 'Glucides'); else add('f', 'Lipides');
    }
    const kFill = fills.length ? fills[0].q : 0;
    const maxFill = Math.max(kFill, ...fills.filter(f => f.q <= kFill * 1.5).map(f => f.q));
    let max = isPc ? Math.min(40, Math.max(6, Math.ceil(q * 2), Math.ceil(maxFill * 1.3))) : Math.min(3000, niceCeil(Math.max(250, q * 2, maxFill * 1.3)));
    const steps = isPc ? [-1, -0.5, 0.5, 1] : [-10, -1, 1, 10];
    const quick = isPc ? [1, 2, 3, 4] : [...new Set([10, 20, 30, 50, 100, 150, 200, food.per !== 100 ? food.per : null].filter(Boolean))].sort((a, b) => a - b);

    const sh = openSheet({
      html: `
        <div class="sheet-head">
          <div class="titles"><h2>${esc(food.name)}</h2><div class="sub num">${fmt(food.kcal)} kcal · P ${fmt(food.p, 1)} · G ${fmt(food.c, 1)} · L ${fmt(food.f, 1)} — ${perLabel(food)}</div></div>
          ${food.ghost ? '' : `<button class="icon-btn" data-act="fav" aria-label="Favori" style="color:var(--accent-2)">${food.fav ? '★' : '☆'}</button>`}
          <button class="icon-btn" data-act="close" aria-label="Fermer">✕</button>
        </div>
        <div class="sheet-body">
          <div class="qty-top"><input class="qv num" inputmode="decimal" value="${fmtIn(q)}" aria-label="Quantité"><span class="unit">${isPc ? 'pièce(s)' : 'g'}</span></div>
          <input type="range" class="qty-slider" min="0" max="${max}" step="${isPc ? 0.5 : 1}" value="${q}" aria-label="Curseur de quantité">
          <div class="qty-steps">${steps.map(s => `<button data-act="step" data-v="${s}">${s > 0 ? '+' : '−'}${fmt(Math.abs(s), 1)}</button>`).join('')}</div>
          <div class="chips">${quick.map(v => `<button class="chip" data-act="set" data-v="${v}">${fmtQty(v, food.unit)}</button>`).join('')}</div>
          ${fills.length ? `<div class="fill-row"><span class="lbl">Compléter le repas :</span>${fills.map(f => `<button class="chip" data-act="set" data-v="${f.q}" ${f.q <= 0 ? 'disabled' : ''}>${f.label} <i>${f.q > 0 ? '→ ' + fmtQty(f.q, food.unit) : 'atteint'}</i></button>`).join('')}</div>` : ''}
          <div class="qty-result"></div>
        </div>
        <div class="sheet-foot">
          ${entry || ctx.onDelete ? '<button class="btn danger" data-act="delete">Supprimer</button>' : ''}
          <button class="btn primary" data-act="ok">${entry ? 'Enregistrer' : isMeal ? `Ajouter · ${MEALS[ctx.meal].short}` : 'Valider'}</button>
        </div>`,
      onAction(act, t) {
        if (act === 'step') setQ(roundQ(q + num(t.dataset.v), isPc));
        else if (act === 'set') setQ(num(t.dataset.v));
        else if (act === 'fav') {
          food.fav = !food.fav; save();
          t.textContent = food.fav ? '★' : '☆';
          toast(food.fav ? '⭐ Ajouté aux favoris' : 'Retiré des favoris');
          stack.forEach(s => s !== sh && s.refresh && s.refresh());
        } else if (act === 'ok') confirmQ();
        else if (act === 'delete') {
          if (isMeal) deleteEntry(ctx.meal, entry.id);
          else ctx.onDelete();
          closeSheet();
        }
      },
    });
    const inp = sh.el.querySelector('.qv');
    const slider = sh.el.querySelector('.qty-slider');
    const res = sh.el.querySelector('.qty-result');
    const okBtn = sh.el.querySelector('[data-act=ok]');
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('input', () => { q = Math.max(0, num(inp.value)); syncSlider(); updRes(); });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { inp.blur(); confirmQ(); } });
    slider.addEventListener('input', () => { q = num(slider.value); inp.value = fmtIn(q); updRes(); });

    function syncSlider() {
      if (q > max) { max = isPc ? Math.ceil(q * 1.5) : niceCeil(q * 1.5); slider.max = max; }
      slider.value = q;
    }
    function setQ(v) { q = Math.max(0, v); inp.value = fmtIn(q); syncSlider(); updRes(); }
    function updRes() {
      const k = q * pu.k, c = q * pu.c, p = q * pu.p, f = q * pu.f;
      let html = `<div class="qr-main"><b class="num">${fmt(k)} <small>kcal</small></b>
        <div class="qr-macros num"><span><i class="dot p"></i>P <b>${fmt(p, 1)}</b></span><span><i class="dot c"></i>G <b>${fmt(c, 1)}</b></span><span><i class="dot f"></i>L <b>${fmt(f, 1)}</b></span></div></div>`;
      if (isMeal) {
        const after = base.k + k, rem = tgt.k - after, bad = rem < -1;
        html += `<div class="qr-after ${bad ? 'over' : ''}"><span>${MEALS[ctx.meal].short} après : <b class="num">${fmt(after)}</b> / ${fmt(tgt.k)} kcal</span>
          <span>${rem >= -1 ? `reste <b class="num">${fmt(Math.max(0, rem))}</b>` : `<b class="num">+${fmt(-rem)}</b> en trop`}</span></div>
          <div class="bar ${bad ? 'over' : ''}"><i style="width:${pct(after, tgt.k)}%"></i></div>`;
      }
      res.innerHTML = html;
      okBtn.disabled = !(q > 0);
    }
    function confirmQ() {
      if (!(q > 0)) return;
      if (!isMeal) { ctx.onDone(q); return; }
      commitEntry(ctx.meal, food, q, entry && entry.id);
      closeSheet();
      if (!entry) {
        toast(`✓ ${food.name} · ${fmt(q * pu.k)} kcal`);
        ctx.onAdded && setTimeout(ctx.onAdded, 0);
      }
    }
    updRes();
  }

  function commitEntry(meal, food, q, entryId) {
    const pu = perUnit(food);
    editDay(d => {
      const list = d.entries[meal] || (d.entries[meal] = []);
      const vals = { fid: food.id, name: food.name, unit: food.unit, q, k: pu.k, c: pu.c, p: pu.p, f: pu.f };
      const ex = entryId && list.find(e => e.id === entryId);
      if (ex) Object.assign(ex, vals); else list.push({ id: uid(), ...vals });
    });
    if (!food.ghost) {
      S.lastQty[food.id] = q;
      S.recents = [food.id, ...S.recents.filter(i => i !== food.id)].slice(0, 30);
      save();
    }
  }
  function deleteEntry(meal, id) {
    const dayKey = ui.date;
    let removed = null, idx = -1;
    editDay(d => {
      idx = d.entries[meal].findIndex(e => e.id === id);
      if (idx >= 0) removed = d.entries[meal].splice(idx, 1)[0];
    }, dayKey);
    if (removed) toast(`${removed.name} supprimé`, { label: 'Annuler', fn: () => editDay(d => d.entries[meal].splice(idx, 0, removed), dayKey) });
  }

  /* ---------- Feuille : objectif d'un repas ---------- */
  function openTargetSheet(m) {
    const sh = openSheet({
      html: `<div class="sheet-head"><div class="titles"><h2>${MEALS[m].icon} Objectif · ${MEALS[m].label}</h2></div><button class="icon-btn" data-act="close" aria-label="Fermer">✕</button></div>
        <div class="sheet-body tg-body"></div>`,
      onAction(act, t) {
        const d = getDay(), R = compute(d), def = R.M[m].def;
        if (act === 'tg-step') {
          editDay(dd => {
            const cur = dd.targets[m] != null ? dd.targets[m] : def;
            const n = clamp(cur + num(t.dataset.v), 0, R.T);
            if (n === def) delete dd.targets[m]; else dd.targets[m] = n;
          });
          draw();
        } else if (act === 'tg-reset') { editDay(dd => { delete dd.targets[m]; }); draw(); }
      },
    });
    const body = sh.el.querySelector('.tg-body');
    function draw() {
      const d = getDay(), R = compute(d), x = R.M[m];
      if (m === 'soir') {
        const rows = R.order.filter(k => k !== 'soir').map(k => {
          const y = R.M[k], v = y.used === 'logged' ? y.logged.k : y.planned.k;
          return `<div class="calc-line"><span>${MEALS[k].icon} ${MEALS[k].short} <span class="muted">(${y.used === 'logged' ? 'mangé' : 'prévu'})</span></span><b class="num">− ${fmt(v)}</b></div>`;
        }).join('');
        body.innerHTML = `
          <div class="adj-big num">${fmt(x.target.k)} <small>kcal</small></div>
          <div class="adj-sub">P ${fmt(x.target.p)} g · L ${fmt(x.target.f)} g · G ${fmt(x.target.c)} g</div>
          <div class="calc-line"><span>Objectif du jour</span><b class="num">${fmt(R.T)}</b></div>
          ${rows}
          <div class="calc-line" style="background:var(--surface-3)"><span>🌙 = Soir</span><b class="num">${fmt(Math.max(0, x.rawK))} kcal</b></div>
          <div class="info-box">Le soir sert de <b>tampon</b> : si tu manges plus (ou moins) avant, il s'adapte pour que ta journée tombe pile sur l'objectif. Un repas sans aliment saisi compte pour sa valeur prévue.</div>`;
      } else {
        const over = d.targets[m] != null;
        body.innerHTML = `
          <div class="adj-big num">${fmt(x.planned.k)} <small>kcal</small></div>
          <div class="adj-sub">${fmt((x.planned.k / (R.T || 1)) * 100)} % de ${fmt(R.T)} kcal${over ? ` · défaut ${fmt(x.def)}` : ''}</div>
          <div class="adj-steps">${[-100, -50, 50, 100].map(v => `<button data-act="tg-step" data-v="${v}">${v > 0 ? '+' : '−'}${Math.abs(v)}</button>`).join('')}</div>
          <div class="info-box">Cible ${KIND_LABEL[x.kind].toLowerCase()} : P <b>${fmt(x.planned.p)} g</b> · G <b>${fmt(x.planned.c)} g</b> · L <b>${fmt(x.planned.f)} g</b><br>La différence est automatiquement reportée sur le <b>soir</b>.</div>
          ${over ? `<button class="btn block" style="margin-top:12px" data-act="tg-reset">Revenir au défaut (${fmt(x.def)} kcal)</button>` : ''}`;
      }
    }
    draw();
  }

  /* ---------- Feuille : éditeur d'aliment / recette ---------- */
  function openFoodEditor(food, opts = {}) {
    const isNew = !food;
    const dr = food ? JSON.parse(JSON.stringify(food)) : { id: uid(), name: opts.name || '', kcal: 0, c: 0, p: 0, f: 0, per: 100, unit: 'g', fav: false };
    const sh = openSheet({
      full: true,
      html: `<div class="sheet-head"><div class="titles"><h2>${isNew ? 'Nouvel aliment' : 'Modifier l\'aliment'}</h2></div><button class="icon-btn" data-act="close" aria-label="Fermer">✕</button></div>
        <div class="sheet-body fe-body"></div>
        <div class="sheet-foot">${isNew ? '' : '<button class="btn danger" data-act="fe-delete">Supprimer</button>'}<button class="btn primary" data-act="fe-save">Enregistrer</button></div>`,
      onAction(act, t) {
        if (act === 'fe-unit') { dr.unit = t.dataset.v; dr.per = dr.unit === 'pc' ? 1 : 100; draw(); }
        else if (act === 'fe-fav') { dr.fav = !dr.fav; draw(); }
        else if (act === 'fe-recipe') {
          if (dr.recipe) delete dr.recipe;
          else { dr.recipe = { items: [], mode: 'weight', total: 0 }; applyRecipe(dr); }
          draw();
        } else if (act === 'fe-rmode') { dr.recipe.mode = t.dataset.v; dr.recipe.total = 0; applyRecipe(dr); draw(); }
        else if (act === 'fe-ing-add') {
          openPicker({ mode: 'recipe', excludeId: dr.id, onPick: (fd, q) => { dr.recipe.items.push({ fid: fd.id, q }); applyRecipe(dr); draw(); } });
        } else if (act === 'fe-ing-edit') {
          const i = +t.dataset.i, it = dr.recipe.items[i], fd = foodById(it.fid);
          if (!fd) return;
          openQtySheet({
            mode: 'recipe', food: fd, q: it.q,
            onDone: q => { it.q = q; applyRecipe(dr); draw(); closeSheet(); },
            onDelete: () => { dr.recipe.items.splice(i, 1); applyRecipe(dr); draw(); },
          });
        } else if (act === 'fe-ing-del') { dr.recipe.items.splice(+t.dataset.i, 1); applyRecipe(dr); draw(); }
        else if (act === 'fe-save') saveFood();
        else if (act === 'fe-delete') {
          if (!confirm(`Supprimer « ${dr.name} » ?`)) return;
          S.foods = S.foods.filter(f => f.id !== dr.id);
          S.recents = S.recents.filter(i => i !== dr.id);
          save(); closeSheet(); refreshAll(); toast('Aliment supprimé');
        }
      },
    });
    const body = sh.el.querySelector('.fe-body');
    const inputU = (k, label, unit, ro) => `<label class="form-field"><span>${label}</span><div class="input-u"><input inputmode="decimal" data-k="${k}" value="${fmtIn(dr[k])}" ${ro ? 'readonly' : ''}><span>${unit}</span></div></label>`;
    function calcLine() {
      const issue = foodIssue(dr);
      const calc = dr.p * 4 + dr.c * 4 + dr.f * 9;
      return `<span>${issue ? '⚠️ ' : ''}Calcul depuis les macros</span><b class="num">${fmt(calc)} kcal</b>`;
    }
    function draw() {
      const rc = dr.recipe;
      const ro = !!rc;
      const raw = rc ? recipeRaw(rc) : null;
      body.innerHTML = `
        <div class="form-grid">
          <label class="form-field full"><span>Nom</span><input type="text" data-k="name" value="${esc(dr.name)}" placeholder="Ex. Skyr nature" autocomplete="off"></label>
          ${ro ? '' : `<div class="form-field full"><span>Unité</span><div class="seg">
            <button class="${dr.unit === 'g' ? 'on' : ''}" data-act="fe-unit" data-v="g">Grammes</button>
            <button class="${dr.unit === 'pc' ? 'on' : ''}" data-act="fe-unit" data-v="pc">À la pièce</button></div></div>`}
          ${inputU('per', 'Valeurs pour', dr.unit === 'pc' ? 'pièce(s)' : 'g', ro)}
          ${inputU('kcal', 'Énergie', 'kcal', ro)}
          ${inputU('p', 'Protéines', 'g', ro)}
          ${inputU('c', 'Glucides', 'g', ro)}
          ${inputU('f', 'Lipides', 'g', ro)}
        </div>
        <div class="calc-line fe-calc ${foodIssue(dr) ? 'bad' : ''}">${calcLine()}</div>
        <button class="switch-row" data-act="fe-fav"><span>⭐ Favori</span><span class="switch ${dr.fav ? 'on' : ''}"></span></button>
        <button class="switch-row" data-act="fe-recipe"><span>🍲 Recette (calculée depuis les ingrédients)</span><span class="switch ${rc ? 'on' : ''}"></span></button>
        ${rc ? `
          <div class="section-title"><span>Ingrédients</span><span class="num" style="text-transform:none;letter-spacing:0">${fmt(raw.k)} kcal · ${fmt(raw.w)} g cru</span></div>
          <ul class="ing-list">${rc.items.map((it, i) => {
            const fd = foodById(it.fid);
            return `<li class="ing"><span class="i-name" data-act="fe-ing-edit" data-i="${i}">${fd ? esc(fd.name) : '<span class="muted">(aliment supprimé)</span>'}</span>
              <span class="i-q num" data-act="fe-ing-edit" data-i="${i}">${fd ? fmtQty(it.q, fd.unit) : ''}</span>
              <button class="i-del" data-act="fe-ing-del" data-i="${i}" aria-label="Retirer">✕</button></li>`;
          }).join('')}</ul>
          <button class="btn block" data-act="fe-ing-add">+ Ajouter un ingrédient</button>
          <div class="section-title"><span>Rendement</span></div>
          <div class="seg">
            <button class="${rc.mode !== 'portions' ? 'on' : ''}" data-act="fe-rmode" data-v="weight">Poids total cuit</button>
            <button class="${rc.mode === 'portions' ? 'on' : ''}" data-act="fe-rmode" data-v="portions">Nb de portions</button>
          </div>
          <label class="form-field" style="margin-top:10px"><div class="input-u"><input inputmode="decimal" data-k="rtotal" value="${rc.total ? fmtIn(rc.total) : ''}" placeholder="${rc.mode === 'portions' ? '1' : fmt(raw.w) || '100'}"><span>${rc.mode === 'portions' ? 'portions' : 'g au total'}</span></div></label>
          <p class="hint muted" style="font-size:13px;margin:8px 2px 0">${rc.mode === 'portions' ? 'Les valeurs sont calculées pour 1 portion.' : 'Pèse le plat fini : les valeurs sont calculées pour 100 g cuits. Vide = poids cru des ingrédients.'}</p>` : ''}
      `;
      $$('input[data-k]', body).forEach(inp => {
        if (inp.readOnly) return;
        if (inp.dataset.k !== 'name') inp.addEventListener('focus', () => inp.select());
        inp.addEventListener('input', () => {
          const k = inp.dataset.k;
          if (k === 'name') dr.name = inp.value;
          else if (k === 'rtotal') {
            dr.recipe.total = num(inp.value); applyRecipe(dr);
            ['per', 'kcal', 'p', 'c', 'f'].forEach(kk => { const el = $(`input[data-k="${kk}"]`, body); if (el) el.value = fmtIn(dr[kk]); });
          } else dr[k] = num(inp.value);
          const cl = $('.fe-calc', body);
          cl.innerHTML = calcLine(); cl.classList.toggle('bad', !!foodIssue(dr));
        });
      });
    }
    function saveFood() {
      dr.name = dr.name.trim();
      if (!dr.name) { toast('Donne un nom à l\'aliment'); $('input[data-k=name]', body).focus(); return; }
      if (dr.recipe) applyRecipe(dr);
      if (!(dr.per > 0)) dr.per = dr.unit === 'pc' ? 1 : 100;
      for (const k of ['kcal', 'c', 'p', 'f']) dr[k] = Math.max(0, Math.round(num(dr[k]) * 100) / 100);
      const i = S.foods.findIndex(f => f.id === dr.id);
      if (i >= 0) S.foods[i] = dr; else S.foods.push(dr);
      save(); closeSheet(); refreshAll();
      toast(isNew ? '✓ Aliment créé' : '✓ Aliment modifié');
    }
    draw();
  }

  /* =========================================================
     Actions (vue principale)
     ========================================================= */
  const ACTIONS = {
    'day-prev': () => { ui.date = addDays(ui.date, -1); ui.cfgOpen = null; render(); },
    'day-next': () => { ui.date = addDays(ui.date, 1); ui.cfgOpen = null; render(); },
    'day-today': () => { ui.date = todayKey(); ui.cfgOpen = null; render(); },
    'cfg-toggle': t => { ui.cfgOpen = t.closest('.config').classList.contains('collapsed'); render(); },
    'set-type': t => editDay(d => { d.type = t.dataset.v; }),
    'set-meals': t => {
      const n = +t.dataset.v;
      editDay(d => { d.meals = n; });
      const d = getDay();
      if (n === 3 && d.entries.collation.length) toast('Collation masquée (ses aliments sont conservés)');
    },
    'adj-day': t => editDay(d => { d.adjust = clamp((d.adjust || 0) + num(t.dataset.v), -1500, 1500); }),
    'set-kind': t => editDay(d => { d.kinds[t.dataset.meal] = t.dataset.v; }),
    'flip-kind': t => {
      const m = t.dataset.meal;
      editDay(d => { d.kinds[m] = d.kinds[m] === 'L' ? 'G' : 'L'; });
      toast(`${MEALS[m].label} → ${KIND_LABEL[getDay().kinds[m]]}`);
    },
    'meal-target': t => openTargetSheet(t.dataset.meal),
    'add-food': t => openPicker({ mode: 'meal', meal: t.dataset.meal }),
    'edit-entry': t => openQtySheet({ mode: 'meal', meal: t.dataset.meal, entryId: t.dataset.id }),
    'copy-meal': t => {
      const m = t.dataset.meal, from = S.days[t.dataset.from];
      if (!from) return;
      editDay(d => { d.entries[m] = from.entries[m].map(e => ({ ...e, id: uid() })); });
      toast(`✓ ${MEALS[m].label} copié`, { label: 'Annuler', fn: () => editDay(d => { d.entries[m] = []; }) });
    },
    'foods-filter': t => { ui.foodsFilter = t.dataset.v; render(); },
    'new-food': () => openFoodEditor(null, { name: ui.tab === 'foods' ? ui.foodsQuery : '' }),
    'edit-food': t => { const f = foodById(t.dataset.fid); if (f) openFoodEditor(f); },
    export: () => exportData(),
    import: () => $('#import-file').click(),
    'reset-foods': () => {
      if (!confirm('Remplacer ta base d\'aliments par celle d\'origine (Google Sheet) ?\nTes journées enregistrées sont conservées.')) return;
      S.foods = seedFoods(); S.recents = []; S.lastQty = {}; save(); render(); toast('Base d\'aliments réinitialisée');
    },
  };

  document.addEventListener('click', e => {
    if (e.target.closest('.sheet-wrap')) return;
    const tab = e.target.closest('[data-tab]');
    if (tab) { ui.tab = tab.dataset.tab; render(); window.scrollTo(0, 0); return; }
    const t = e.target.closest('[data-act]');
    if (t && ACTIONS[t.dataset.act]) ACTIONS[t.dataset.act](t, e);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('li[data-act]')) e.target.click();
  });

  /* ---------- toast ---------- */
  let toastTimer;
  function toast(msg, action) {
    const el = $('#toast');
    el.innerHTML = esc(msg) + (action ? ` <button>${esc(action.label)}</button>` : '');
    if (action) el.querySelector('button').onclick = () => { action.fn(); el.classList.remove('show'); };
    el.style.pointerEvents = action ? 'auto' : 'none';
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), action ? 4500 : 2200);
  }

  /* ---------- changement de jour si l'app reste ouverte ---------- */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const t = todayKey();
    if (t !== ui.lastToday) {
      if (ui.date === ui.lastToday) { ui.date = t; ui.cfgOpen = null; }
      ui.lastToday = t;
      render();
    }
  });

  /* ---------- démarrage ---------- */
  history.replaceState({ depth: 0 }, '');
  render();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  window.__kcal = { compute, getDay, get S() { return S; } }; // debug
})();
