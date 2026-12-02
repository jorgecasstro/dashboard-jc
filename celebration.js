/* Celebración con Goku: una por cobro, en orden, con billetes cayendo. */
(function (root) {
  'use strict';
  const queue = [];
  let playing = false;
  let opts = { ms: 5200 };

  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
  const reduced = () => root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function whenVisible() {
    if (!document.hidden) return Promise.resolve();
    return new Promise((res) => {
      const f = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', f); res(); } };
      document.addEventListener('visibilitychange', f);
    });
  }

  function makeBills(n) {
    const box = $('bills');
    box.innerHTML = '';
    if (reduced()) return;
    for (let i = 0; i < n; i++) {
      const b = document.createElement('i');
      b.className = 'bill';
      const w = 54 + Math.random() * 56;
      b.style.cssText = '--x:' + (Math.random() * 100).toFixed(1) + '%;--w:' + w.toFixed(0) + 'px;--dur:' +
        (2.6 + Math.random() * 2.2).toFixed(2) + 's;--delay:-' + (Math.random() * 4).toFixed(2) + 's;--dx:' +
        ((Math.random() - 0.5) * 240).toFixed(0) + 'px;--r0:' + ((Math.random() - 0.5) * 80).toFixed(0) + 'deg;--r1:' +
        ((Math.random() - 0.5) * 720).toFixed(0) + 'deg';
      box.appendChild(b);
    }
  }

  function countUp(el, to, ms) {
    if (reduced()) { el.textContent = usd(to); return; }
    const t0 = performance.now();
    (function tick(t) {
      const p = Math.min(1, (t - t0) / ms);
      el.textContent = usd(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(tick);
    })(t0);
  }

  async function play(ev) {
    const o = $('celebration');
    $('celName').textContent = ev.agentName;
    makeBills(48);
    o.setAttribute('aria-hidden', 'false');
    o.classList.add('show');
    countUp($('celAmount'), ev.amount, 1100);
    await sleep(opts.ms);
    o.classList.remove('show');
    o.setAttribute('aria-hidden', 'true');
    await sleep(500);
    $('bills').innerHTML = '';
  }

  async function run() {
    playing = true;
    while (queue.length) { await whenVisible(); await play(queue.shift()); }
    playing = false;
  }

  root.STSCelebration = {
    configure(o) { opts = Object.assign(opts, o || {}); },
    enqueue(events) { if (!events || !events.length) return; queue.push.apply(queue, events); if (!playing) run(); },
    pending() { return queue.length + (playing ? 1 : 0); }
  };
})(typeof self !== 'undefined' ? self : this);
