/* Ejecutar: node tests/core.test.js */
const assert = require('assert');
const C = require('../js/core.js');
const Demo = require('../js/demo.js');

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('  ✓ ' + name); };
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, a + ' != ' + b);

async function load(src, tracker) {
  const d = await src.fetch();
  const parsed = C.parseAgents(d.main, d.mainFmt);
  const cobros = C.parseCobros(d.cobros);
  const byId = new Map(parsed.agents.map((a) => [a.id, a]));
  const events = tracker.ingest(cobros, byId);
  const now = d.meta.nowSerial();
  return { parsed, cobros, events, sum: C.summarize(parsed), aud: C.audit(cobros, now, parsed.agents), now };
}

(async () => {
  console.log('Pruebas del dashboard');
  const src = Demo.create();
  const tr = new C.CelebrationTracker();

  await test('La primera lectura muestra totales y NO dispara celebraciones', async () => {
    const r = await load(src, tr);
    assert.strictEqual(r.events.length, 0);
    assert.strictEqual(r.parsed.agents.length, 8);
    assert.ok(r.sum.month > 0 && r.sum.goal > 0);
    assert.ok(r.sum.companyRecordText.startsWith('$'));
  });

  await test('Total mensual del dashboard = registro de Cobros (verificación cruzada)', async () => {
    const r = await load(src, tr);
    near(r.sum.month, r.aud.month);
    near(r.sum.today, r.aud.today);
    near(r.sum.month, r.parsed.agents.reduce((t, a) => t + a.weeks.reduce((x, y) => x + y, 0), 0)); // semanas = mes
  });

  await test('Agregar un agente no requiere cambiar código', async () => {
    src.addAgent();
    const r = await load(src, tr);
    assert.strictEqual(r.parsed.agents.length, 9);
    assert.strictEqual(r.events.length, 0);
  });

  await test('Renombrar conserva cobros e historial y no celebra', async () => {
    const before = await load(src, tr);
    const id = src.agents[0].id;
    const prev = before.parsed.agents.find((a) => a.id === id);
    src.renameFirst();
    const after = await load(src, tr);
    const cur = after.parsed.agents.find((a) => a.id === id);
    assert.notStrictEqual(cur.name, prev.name);
    near(cur.monthly, prev.monthly);
    assert.strictEqual(after.events.length, 0);
  });

  await test('Reordenar filas conserva el monto de cada agente', async () => {
    const before = await load(src, tr);
    src.shuffle();
    const after = await load(src, tr);
    before.parsed.agents.forEach((a) => near(after.parsed.agents.find((x) => x.id === a.id).monthly, a.monthly));
    assert.strictEqual(after.events.length, 0);
  });

  await test('Dos cobros seguidos entre lecturas generan dos celebraciones en orden', async () => {
    const a = src.addCobro(src.agents[2].id, 300);
    const b = src.addCobro(src.agents[3].id, 450);
    const r = await load(src, tr);
    assert.strictEqual(r.events.length, 2);
    assert.deepStrictEqual(r.events.map((e) => e.id), [a.id, b.id]);
    assert.strictEqual(r.events[0].amount, 300);
    assert.strictEqual(r.events[1].agentName, src.agents[3].name);
    near(r.sum.month, r.aud.month);
    const again = await load(src, tr);
    assert.strictEqual(again.events.length, 0); // mismo ID no se repite
  });

  await test('Corregir un monto actualiza el total sin celebrar', async () => {
    const before = await load(src, tr);
    src.correctLast();
    const r = await load(src, tr);
    assert.strictEqual(r.events.length, 0);
    near(r.sum.month, before.sum.month + 75);
    near(r.sum.month, r.aud.month);
  });

  await test('Editar una meta no celebra y actualiza el total de metas', async () => {
    const before = await load(src, tr);
    src.changeGoal();
    const r = await load(src, tr);
    assert.strictEqual(r.events.length, 0);
    near(r.sum.goal, before.sum.goal + 500);
  });

  await test('Un cobro con #nocelebrar o monto negativo no dispara a Goku', async () => {
    const c = src.addCobro(src.agents[1].id, 100); c.note = '#NoCelebrar migrado';
    const n = src.addCobro(src.agents[1].id, -40);
    const r = await load(src, tr);
    assert.strictEqual(r.events.length, 0);
    near(r.sum.month, r.aud.month);
  });

  await test('Meta vacía o cero muestra «Sin meta»', async () => {
    assert.strictEqual(C.pctText(null), 'Sin meta');
    const p = C.parseAgents([['Name', 'Goal', 'MonthlyCharged'], ['A', 0, 50], ['B', '', 10]], null);
    assert.strictEqual(C.agentPct(p.agents[0]), null);
    assert.strictEqual(C.summarize(p).pct, null);
  });

  await test('Una ID de cobro duplicada se detecta en la verificación cruzada', async () => {
    const d = await src.fetch();
    d.cobros.push(d.cobros[1].slice()); // fila copiada con la misma ID
    const parsed = C.parseAgents(d.main, d.mainFmt);
    const aud = C.audit(C.parseCobros(d.cobros), d.meta.nowSerial(), parsed.agents);
    assert.strictEqual(aud.duplicates, 1);
  });

  await test('Semanas: 1-7, 8-14, 15-21, 22-fin', async () => {
    const e = [[1, 0], [7, 0], [8, 1], [14, 1], [15, 2], [21, 2], [22, 3], [31, 3]];
    e.forEach(([d, w]) => assert.strictEqual(C.weekIndex(d), w));
  });

  await test('Lee por encabezado aunque cambie el orden de columnas y hay filas sin nombre', async () => {
    const p = C.parseAgents([
      ['MonthlyCharged', 'AgentID', 'Name', 'Goal'], [100, 'X1', 'Zeta', 500], [999, 'X2', '', 1], [50, 'X3', 'Alfa', '']], null);
    assert.strictEqual(p.agents.length, 2);
    assert.strictEqual(C.sortAgents(p.agents)[0].name, 'Zeta');
    assert.strictEqual(p.agents[1].goal, null);
  });

  await test('Etiqueta del período en la zona de la hoja', async () => {
    const s = C.nowSerial('America/Mexico_City', new Date('2026-12-01T05:30:00Z')); // aún 30 nov en CDMX
    assert.strictEqual(C.periodLabel(s), 'Noviembre 2026');
    const s2 = C.nowSerial('America/Mexico_City', new Date('2026-12-01T12:00:00Z'));
    assert.strictEqual(C.periodLabel(s2), 'Diciembre 2026');
  });

  console.log('\n' + passed + ' pruebas OK');
})().catch((e) => { console.error('\nFALLÓ:', e); process.exit(1); });
