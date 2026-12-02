/* Hoja de cálculo FICTICIA en memoria para la demostración y las pruebas.
   Produce las mismas filas que devolvería la API de Google Sheets. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.STSDemo = factory(root.STSCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const HEAD = ['Name', 'Fee', 'Goal', 'Today', 'Week1', 'Week2', 'Week3', 'Week4',
    'CompanyRecord', 'BrokerRecord', 'MonthlyCharged', 'AgentID'];
  const NAMES = ['Ana Demo', 'Bruno Demo', 'Carla Demo', 'Diego Demo', 'Elena Demo', 'Fabián Demo', 'Gloria Demo', 'Héctor Demo'];
  const money = (n) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* Reloj simulado: día 18 del mes en curso con la hora real, para que se vean las cuatro semanas. */
  function defaultClock() {
    return function () {
      const d = new Date();
      return Date.UTC(d.getFullYear(), d.getMonth(), 18, d.getHours(), d.getMinutes(), d.getSeconds()) / 864e5 + 25569;
    };
  }

  function create(opts) {
    opts = opts || {};
    const clock = opts.clock || defaultClock();
    const rand = rng(opts.seed || 2026);
    let agentSeq = 0, cobroSeq = 0, renameSeq = 0;
    const record = 58250;

    const agents = NAMES.map((name, i) => ({
      id: 'AG-DEMO' + String(++agentSeq).padStart(4, '0'),
      name, goal: [6000, 5000, 7500, 4000, 6500, 3500, 5500, 4500][i],
      fee: [150, 200, 120, 0.08, 175, 100, 0.1, 140][i],
      feeFmt: ['$150.00', '$200.00', '$120.00', '8%', '$175.00', '$100.00', '10%', '$140.00'][i],
      broker: 1200 + Math.round(rand() * 9000)
    }));
    const cobros = [];
    const now0 = clock();
    const mb0 = C.monthBounds(now0);
    agents.forEach((a) => {
      const n = 5 + Math.floor(rand() * 8);
      for (let k = 0; k < n; k++) {
        const day = 1 + Math.floor(rand() * 17); // días 1..17
        cobros.push({
          id: 'CB-DEMO' + String(++cobroSeq).padStart(4, '0'),
          serial: mb0.start + day - 1 + 0.4 + rand() * 0.4,
          agentId: a.id, agentName: a.name,
          amount: 100 + Math.round(rand() * 700), note: ''
        });
      }
    });
    // Un par de cobros de "hoy" para que la columna Today no salga vacía
    [0, 2, 4].forEach((i) => cobros.push({
      id: 'CB-DEMO' + String(++cobroSeq).padStart(4, '0'),
      serial: Math.floor(now0) + 0.25, agentId: agents[i].id, agentName: agents[i].name,
      amount: 150 + i * 60, note: ''
    }));

    function totalsFor(a) {
      const n = clock(), mb = C.monthBounds(n), day = Math.floor(n);
      const w = [0, 0, 0, 0]; let today = 0, month = 0;
      cobros.forEach((c) => {
        if (c.agentId !== a.id) return;
        if (c.serial >= mb.start && c.serial < mb.end) {
          month += c.amount;
          w[C.weekIndex(Math.floor(c.serial - mb.start) + 1)] += c.amount;
        }
        if (c.serial >= day && c.serial < day + 1) today += c.amount;
      });
      return { w, today, month };
    }

    const api = {
      isDemo: true,
      agents, cobros,
      async fetch() {
        const main = [HEAD], mainFmt = [HEAD];
        agents.forEach((a, i) => {
          const t = totalsFor(a);
          main.push([a.name, a.fee, a.goal === null ? '' : a.goal, t.today, ...t.w,
            i === 0 ? record : '', a.broker, t.month, a.id]);
          mainFmt.push([a.name, a.feeFmt, a.goal === null ? '' : money(a.goal), money(t.today), ...t.w.map(money),
            i === 0 ? money(record) : '', money(a.broker), money(t.month), a.id]);
        });
        const cob = [['ID', 'FechaHora', 'Agente', 'MontoUSD', 'AgentID', 'Nota']];
        cobros.forEach((c) => cob.push([c.id, c.serial, c.agentName, c.amount, c.agentId, c.note]));
        return {
          main, mainFmt, cobros: cob,
          meta: { timeZone: 'America/Mexico_City', nowSerial: clock }
        };
      },
      /* Acciones de prueba: equivalen a editar la hoja */
      addCobro(agentId, amount) {
        const a = agents.find((x) => x.id === agentId) || agents[Math.floor(rand() * agents.length)];
        const c = {
          id: 'CB-DEMO' + String(++cobroSeq).padStart(4, '0'), serial: clock(),
          agentId: a.id, agentName: a.name, amount: amount || 100 + Math.round(rand() * 800), note: ''
        };
        cobros.push(c); return c;
      },
      correctLast() {
        const c = cobros[cobros.length - 1];
        c.amount += 75; return c;
      },
      renameFirst() {
        const a = agents[0]; renameSeq++;
        a.name = 'Renombrado ' + renameSeq + ' Demo';
        cobros.forEach((c) => { if (c.agentId === a.id) c.agentName = a.name; });
        return a;
      },
      addAgent() {
        const a = {
          id: 'AG-DEMO' + String(++agentSeq).padStart(4, '0'), name: 'Agente Nuevo ' + agentSeq + ' Demo',
          goal: 4000, fee: 130, feeFmt: '$130.00', broker: 0
        };
        agents.push(a); return a;
      },
      changeGoal() { agents[1].goal = (agents[1].goal || 0) + 500; return agents[1]; },
      shuffle() {
        for (let i = agents.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1)); [agents[i], agents[j]] = [agents[j], agents[i]];
        }
      }
    };
    return api;
  }

  return { create };
});
