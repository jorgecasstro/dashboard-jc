/* Lógica pura del dashboard (sin DOM). Funciona en navegador y en Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.STSCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SERIAL_UNIX_EPOCH = 25569; // 1970-01-01 en serial de Sheets
  const HEADERS = ['Name', 'Fee', 'Goal', 'Today', 'Week1', 'Week2', 'Week3', 'Week4',
    'CompanyRecord', 'BrokerRecord', 'MonthlyCharged'];

  const norm = (s) => String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, '');
  const has = (v) => v !== '' && v !== null && v !== undefined;
  const toNum = (v) => {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (typeof v === 'string') {
      const n = parseFloat(v.replace(/[^0-9.\-]/g, ''));
      return isFinite(n) ? n : 0;
    }
    return 0;
  };

  function headerIndex(row) {
    const map = {};
    (row || []).forEach((h, i) => {
      const k = norm(h);
      if (k && !(k in map)) map[k] = i;
    });
    return map;
  }

  /* ---------- Agentes ---------- */
  function parseAgents(raw, fmt) {
    const rows = raw || [];
    if (!rows.length) return { agents: [], missing: HEADERS.slice(), hasAgentId: false, companyRecordText: '' };
    const idx = headerIndex(rows[0]);
    const missing = HEADERS.filter((h) => !(norm(h) in idx));
    const hasAgentId = 'agentid' in idx;
    const cell = (r, name) => {
      const i = idx[norm(name)];
      return i === undefined || r[i] === undefined || r[i] === null ? '' : r[i];
    };
    const agents = [];
    const usedIds = new Set();
    let companyRecordText = '';
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const fr = (fmt && fmt[i]) || [];
      const fcell = (name) => {
        const j = idx[norm(name)];
        return j === undefined || fr[j] === undefined || fr[j] === null ? '' : String(fr[j]);
      };
      if (!companyRecordText) {
        const cr = fcell('CompanyRecord') || (has(cell(r, 'CompanyRecord')) ? String(cell(r, 'CompanyRecord')) : '');
        if (cr) companyRecordText = cr;
      }
      const name = String(cell(r, 'Name')).trim();
      if (!name) continue;
      let id = String(cell(r, 'AgentID')).trim();
      if (!id || usedIds.has(id)) id = 'nombre:' + name.toLowerCase(); // respaldo si falta el ID
      usedIds.add(id);
      const goalRaw = cell(r, 'Goal');
      agents.push({
        id, name, row: i + 1,
        feeText: fcell('Fee') || (has(cell(r, 'Fee')) ? String(cell(r, 'Fee')) : ''),
        goal: has(goalRaw) && toNum(goalRaw) > 0 ? toNum(goalRaw) : null,
        today: toNum(cell(r, 'Today')),
        weeks: [1, 2, 3, 4].map((n) => toNum(cell(r, 'Week' + n))),
        monthly: toNum(cell(r, 'MonthlyCharged')),
        brokerText: fcell('BrokerRecord') || (has(cell(r, 'BrokerRecord')) ? String(cell(r, 'BrokerRecord')) : '')
      });
    }
    return { agents, missing, hasAgentId, companyRecordText };
  }

  function sortAgents(agents) {
    return agents.slice().sort((a, b) => (b.monthly - a.monthly) || a.name.localeCompare(b.name, 'es'));
  }

  function summarize(parsed) {
    const agents = parsed.agents;
    const sum = (f) => agents.reduce((t, a) => t + f(a), 0);
    const goal = sum((a) => a.goal || 0);
    const month = sum((a) => a.monthly);
    return {
      today: sum((a) => a.today),
      month,
      goal,
      pct: goal > 0 ? (month / goal) * 100 : null,
      companyRecordText: parsed.companyRecordText || ''
    };
  }

  function agentPct(a) { return a.goal ? (a.monthly / a.goal) * 100 : null; }

  /* ---------- Cobros ---------- */
  function parseCobros(raw) {
    const rows = raw || [];
    if (!rows.length) return [];
    const idx = headerIndex(rows[0]);
    const col = (names) => { for (const n of names) if (norm(n) in idx) return idx[norm(n)]; return -1; };
    const cId = col(['ID', 'CobroID']), cTs = col(['FechaHora', 'Fecha']),
      cName = col(['Agente', 'Agent']), cAmt = col(['MontoUSD', 'Monto']),
      cAid = col(['AgentID']), cNote = col(['Nota', 'Notas']);
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const get = (c) => (c < 0 || r[c] === undefined || r[c] === null ? '' : r[c]);
      const id = String(get(cId)).trim();
      if (!id) continue;
      out.push({
        id, row: i + 1,
        serial: typeof get(cTs) === 'number' ? get(cTs) : 0,
        agentName: String(get(cName)).trim(),
        amount: toNum(get(cAmt)),
        agentId: String(get(cAid)).trim(),
        note: String(get(cNote))
      });
    }
    return out;
  }

  /* Una celebración por cada ID nuevo. La primera lectura solo fija la línea base. */
  class CelebrationTracker {
    constructor() { this.seen = new Set(); this.ready = false; }
    ingest(cobros, agentsById) {
      const fresh = [];
      for (const c of cobros) {
        if (!c.id || this.seen.has(c.id)) continue;
        this.seen.add(c.id);
        fresh.push(c);
      }
      if (!this.ready) { this.ready = true; return []; }
      return fresh
        .filter((c) => c.amount > 0 && !/#nocelebrar/i.test(c.note))
        .sort((a, b) => (a.serial - b.serial) || (a.row - b.row))
        .map((c) => {
          const a = agentsById && agentsById.get(c.agentId);
          return { id: c.id, amount: c.amount, agentName: (a && a.name) || c.agentName || 'Agente' };
        });
    }
  }

  /* ---------- Fechas (serial de Sheets, hora de pared de la zona de la hoja) ---------- */
  function nowSerial(timeZone, date) {
    const d = date || new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(d).reduce((o, p) => (o[p.type] = p.value, o), {});
    const ms = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return ms / 864e5 + SERIAL_UNIX_EPOCH;
  }
  function serialToUTC(serial) { return new Date((serial - SERIAL_UNIX_EPOCH) * 864e5); }
  function monthBounds(serial) {
    const d = serialToUTC(Math.floor(serial));
    const y = d.getUTCFullYear(), m = d.getUTCMonth();
    return {
      y, m,
      start: Date.UTC(y, m, 1) / 864e5 + SERIAL_UNIX_EPOCH,
      end: Date.UTC(y, m + 1, 1) / 864e5 + SERIAL_UNIX_EPOCH
    };
  }
  /* Criterio de semanas: 1-7, 8-14, 15-21, 22-fin de mes. Debe coincidir con Code.gs. */
  function weekIndex(dayOfMonth) { return dayOfMonth <= 7 ? 0 : dayOfMonth <= 14 ? 1 : dayOfMonth <= 21 ? 2 : 3; }
  function periodLabel(serial) {
    const mb = monthBounds(serial);
    const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    return meses[mb.m] + ' ' + mb.y;
  }

  /* Verificación cruzada: recalcula hoy y mes desde el registro de Cobros (sin duplicar IDs). */
  function audit(cobros, serialNow, agents) {
    const ids = new Set(agents.map((a) => a.id));
    const mb = monthBounds(serialNow);
    const day = Math.floor(serialNow);
    const seen = new Set();
    let month = 0, today = 0, duplicates = 0;
    for (const c of cobros) {
      if (seen.has(c.id)) { duplicates++; continue; }
      seen.add(c.id);
      if (!ids.has(c.agentId)) continue;
      if (c.serial >= mb.start && c.serial < mb.end) month += c.amount;
      if (c.serial >= day && c.serial < day + 1) today += c.amount;
    }
    return { month, today, duplicates };
  }

  /* ---------- Formato ---------- */
  const usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const usd = (n) => usdFmt.format(n || 0);
  function pctText(p) {
    if (p === null || p === undefined) return 'Sin meta';
    return new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 }).format(p) + '%';
  }

  return {
    HEADERS, parseAgents, sortAgents, summarize, agentPct, parseCobros, CelebrationTracker,
    nowSerial, monthBounds, weekIndex, periodLabel, audit, usd, pctText, toNum
  };
});
