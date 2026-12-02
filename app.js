(function () {
  'use strict';
  const C = window.STSCore;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const cfg = Object.assign({ pollMs: 15000, celebrationMs: 5200, cobrosSheet: 'Cobros', mainGid: 0 }, window.STS_CONFIG || {});
  const LS = 'sts-dashboard-config';
  const stored = (() => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { return {}; } })();
  if (!cfg.spreadsheetId && stored.spreadsheetId) cfg.spreadsheetId = stored.spreadsheetId;
  if (!cfg.clientId && stored.clientId) cfg.clientId = stored.clientId;
  if (stored.mainGid !== undefined && !window.STS_CONFIG.spreadsheetId) cfg.mainGid = stored.mainGid;

  const demoMode = window.STS_FORCE_DEMO || /[?&]demo(=1|=true|&|$)/.test(location.search);
  const tracker = new C.CelebrationTracker();
  window.STSCelebration.configure({ ms: cfg.celebrationMs });
  if (cfg.gokuImage) $('celImg').src = cfg.gokuImage;
  if (cfg.logoImage) $('logo').src = cfg.logoImage;

  let source = null, busy = false, timer = null, lastOk = null, lastSig = '', everLoaded = false;

  /* ---------- Estado ---------- */
  const timeStr = (d) => d.toLocaleTimeString('es-MX', { hour12: false });
  function setStatus(kind, msg) {
    const el = $('status');
    el.className = 'status ' + kind;
    let text;
    if (kind === 'ok') text = 'Actualizado ' + timeStr(lastOk);
    else if (kind === 'error') text = (lastOk ? 'Sin conexión · última lectura ' + timeStr(lastOk) : 'No se pudo leer la hoja') + (msg ? ' · ' + msg : '');
    else text = msg || 'Conectando…';
    $('statusText').textContent = text;
  }

  /* ---------- Render ---------- */
  function bar(p) {
    const w = p === null ? 0 : Math.max(0, Math.min(100, p));
    return '<div class="bar' + (p !== null && p >= 100 ? ' done' : '') + '"><span style="width:' + w.toFixed(1) + '%"></span></div>';
  }
  const money = (n) => '<span class="' + (n ? '' : 'zero') + '">' + C.usd(n) + '</span>';

  function render(parsed, sorted, sum, aud, serial) {
    $('period').textContent = C.periodLabel(serial);
    $('kToday').textContent = C.usd(sum.today);
    $('kMonth').textContent = C.usd(sum.month);
    $('kGoal').textContent = sum.goal > 0 ? C.usd(sum.goal) : 'Sin meta';
    $('kPct').textContent = C.pctText(sum.pct);
    $('kPctBar').style.width = sum.pct === null ? '0%' : Math.min(100, sum.pct) + '%';
    $('kPctBar').parentNode.setAttribute('aria-valuenow', sum.pct === null ? 0 : Math.round(sum.pct));
    $('kPctBar').parentNode.classList.toggle('done', sum.pct !== null && sum.pct >= 100);
    $('kRecord').textContent = sum.companyRecordText || '—';

    $('emptyMsg').hidden = sorted.length > 0;
    $('rows').innerHTML = sorted.map((a, i) => {
      const p = C.agentPct(a);
      return '<tr class="rank-' + (i + 1) + '">' +
        '<td class="c-rank" data-label="#"><b>' + (i + 1) + '</b></td>' +
        '<td class="c-name" data-label="Agente">' + esc(a.name) + '</td>' +
        '<td class="c-fee" data-label="Fee">' + esc(a.feeText || '—') + '</td>' +
        '<td class="c-num" data-label="Goal">' + (a.goal ? money(a.goal) : '<span class="nogoal">Sin meta</span>') + '</td>' +
        '<td class="c-num" data-label="Today">' + money(a.today) + '</td>' +
        a.weeks.map((w, k) => '<td class="c-num c-week" data-label="Week ' + (k + 1) + '">' + money(w) + '</td>').join('') +
        '<td class="c-num c-month" data-label="Monthly">' + C.usd(a.monthly) + '</td>' +
        '<td class="c-pct" data-label="Avance"><span class="pct-text">' + C.pctText(p) + '</span>' + bar(p) + '</td>' +
        '<td class="c-num c-broker" data-label="Broker Record">' + esc(a.brokerText || '—') + '</td>' +
        '</tr>';
    }).join('');

    const warn = [];
    if (aud.duplicates) warn.push(aud.duplicates + ' cobro(s) con ID repetido en la pestaña Cobros');
    if (Math.abs(aud.month - sum.month) > 0.005) warn.push('el mes de la hoja (' + C.usd(sum.month) + ') difiere del registro (' + C.usd(aud.month) + ')');
    if (parsed.missing.length) warn.push('faltan encabezados: ' + parsed.missing.join(', '));
    if (!parsed.hasAgentId && !demoMode) warn.push('sin columna AgentID: el historial se liga al nombre');
    $('audit').hidden = !warn.length;
    $('audit').textContent = warn.length ? '⚠ Revisar: ' + warn.join(' · ') : '';
  }

  function apply(data) {
    const parsed = C.parseAgents(data.main, data.mainFmt);
    const cobros = C.parseCobros(data.cobros);
    const serial = data.meta.nowSerial ? data.meta.nowSerial() : C.nowSerial(data.meta.timeZone);
    const sorted = C.sortAgents(parsed.agents);
    const sum = C.summarize(parsed);
    const aud = C.audit(cobros, serial, parsed.agents);
    const sig = JSON.stringify([sorted, sum, aud, parsed.missing, serial | 0]);
    if (sig !== lastSig) { lastSig = sig; render(parsed, sorted, sum, aud, serial); }
    const byId = new Map(parsed.agents.map((a) => [a.id, a]));
    window.STSCelebration.enqueue(tracker.ingest(cobros, byId));
  }

  /* ---------- Ciclo de lectura ---------- */
  async function refresh() {
    if (busy || !source) return;
    busy = true;
    try {
      const data = await source.fetch();
      apply(data);
      lastOk = new Date(); everLoaded = true;
      setStatus('ok');
      $('connectBtn').hidden = true;
      showGate(false);
    } catch (e) {
      if (e.code === 'AUTH') {
        if (!everLoaded) openGate('connect', e.message); else $('connectBtn').hidden = false;
      }
      setStatus('error', e.message);
    } finally { busy = false; }
  }
  function schedule() {
    clearInterval(timer);
    timer = setInterval(refresh, cfg.pollMs);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  }

  /* ---------- Pantalla de configuración ---------- */
  function showGate(v) { $('gate').hidden = !v; }
  function openGate(mode, err) {
    showGate(true);
    $('gateErr').textContent = err || '';
    const setup = mode === 'setup';
    $('setupForm').hidden = !setup;
    $('authBox').hidden = setup;
    $('gateTitle').textContent = setup ? 'Configurar conexión' : 'Autoriza el acceso a tu hoja';
    $('gateText').textContent = setup
      ? 'Pega el ID de tu hoja y el Client ID de Google. Se guardan solo en este navegador.'
      : 'La hoja es privada. Inicia sesión con la cuenta de Google que tiene acceso. Solo se pide permiso de lectura.';
    if (setup) {
      $('fSheet').value = cfg.spreadsheetId || '';
      $('fClient').value = cfg.clientId || '';
      $('fGid').value = cfg.mainGid || 0;
    }
  }
  function sheetIdFrom(v) { const m = String(v).match(/\/d\/([a-zA-Z0-9-_]+)/); return m ? m[1] : String(v).trim(); }

  $('setupForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const id = sheetIdFrom($('fSheet').value), client = $('fClient').value.trim();
    if (!id || !/\.apps\.googleusercontent\.com$/.test(client)) {
      $('gateErr').textContent = 'Revisa el ID de la hoja y que el Client ID termine en .apps.googleusercontent.com';
      return;
    }
    try { localStorage.setItem(LS, JSON.stringify({ spreadsheetId: id, clientId: client, mainGid: Number($('fGid').value) || 0 })); } catch (e) { /* ignorar */ }
    location.reload();
  });
  $('demoBtn').addEventListener('click', () => { location.search = '?demo=1'; });
  const connect = async () => {
    try { await source.connect(); $('gateErr').textContent = ''; refresh(); }
    catch (e) { $('gateErr').textContent = e.message; }
  };
  $('authBtn').addEventListener('click', connect);
  $('connectBtn').addEventListener('click', connect);

  /* ---------- Demo ---------- */
  function startDemo() {
    document.body.classList.add('is-demo');
    $('demoBanner').hidden = false;
    $('demoPanel').hidden = false;
    source = window.STSDemo.create();
    const acts = {
      cobro: () => source.addCobro(),
      dos: () => { source.addCobro(); source.addCobro(); },
      corregir: () => source.correctLast(),
      renombrar: () => source.renameFirst(),
      agente: () => source.addAgent(),
      meta: () => source.changeGoal(),
      orden: () => source.shuffle()
    };
    $('demoPanel').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-act]');
      if (!b) return;
      acts[b.dataset.act]();
      refresh();
    });
    window.__sts = { source, refresh, tracker }; // para pruebas manuales en consola
  }

  /* ---------- Inicio ---------- */
  if (demoMode) { startDemo(); refresh(); schedule(); }
  else if (!cfg.spreadsheetId || !cfg.clientId) { openGate('setup'); setStatus('idle', 'Sin configurar'); }
  else {
    source = window.STSSheets.create(cfg);
    setStatus('idle', 'Esperando autorización…');
    refresh(); schedule();
  }
})();
