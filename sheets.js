/* Lectura de Google Sheets con OAuth (Google Identity Services) y la API v4.
   Solo pide el permiso de lectura. El Client ID no es un secreto; no hay claves en el sitio. */
(function (root) {
  'use strict';
  const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
  const API = 'https://sheets.googleapis.com/v4/spreadsheets/';

  function authError(msg) { const e = new Error(msg); e.code = 'AUTH'; return e; }
  const q = (title) => "'" + String(title).replace(/'/g, "''") + "'";

  function create(cfg) {
    let token = null, tokenExp = 0, meta = null, metaAt = 0;

    function loadGis() {
      return new Promise((resolve, reject) => {
        if (root.google && root.google.accounts && root.google.accounts.oauth2) return resolve();
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('No se pudo cargar Google Identity Services'));
        document.head.appendChild(s);
      });
    }

    async function authorize(interactive) {
      await loadGis();
      return new Promise((resolve, reject) => {
        const client = root.google.accounts.oauth2.initTokenClient({
          client_id: cfg.clientId,
          scope: SCOPE,
          callback: (r) => {
            if (r.error) return reject(authError('Autorización rechazada: ' + r.error));
            token = r.access_token;
            tokenExp = Date.now() + Math.max(60, (r.expires_in || 3600) - 120) * 1000;
            resolve(token);
          },
          error_callback: (e) => reject(authError('Se necesita volver a autorizar (' + ((e && e.type) || 'popup') + ')'))
        });
        client.requestAccessToken({ prompt: interactive ? 'select_account' : '' });
      });
    }

    async function ensureToken() {
      if (token && Date.now() < tokenExp) return token;
      return authorize(false); // renovación silenciosa; si el navegador bloquea el popup, pide un clic
    }

    function friendly(status, body) {
      const m = body && body.error && body.error.message ? ' · ' + body.error.message : '';
      if (status === 403) return 'Sin permiso para esta hoja: usa la cuenta de Google que tiene acceso' + m;
      if (status === 404) return 'No se encontró la hoja: revisa el ID' + m;
      if (status === 400) return 'Rango no válido: ¿existe la pestaña «' + cfg.cobrosSheet + '»?' + m;
      if (status === 429) return 'Límite de lecturas de Google: se reintentará' + m;
      return 'Error de Google Sheets (' + status + ')' + m;
    }

    async function api(url) {
      let t = await ensureToken();
      let r = await fetch(url, { headers: { Authorization: 'Bearer ' + t } });
      if (r.status === 401) { token = null; t = await ensureToken(); r = await fetch(url, { headers: { Authorization: 'Bearer ' + t } }); }
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        const e = new Error(friendly(r.status, body));
        if (r.status === 401) e.code = 'AUTH';
        throw e;
      }
      return r.json();
    }

    async function getMeta(force) {
      if (!force && meta && Date.now() - metaAt < 10 * 60 * 1000) return meta;
      const d = await api(API + cfg.spreadsheetId + '?fields=properties(timeZone,title),sheets.properties(sheetId,title)');
      const main = (d.sheets || []).find((s) => s.properties.sheetId === Number(cfg.mainGid));
      if (!main) throw new Error('No hay una pestaña con gid=' + cfg.mainGid + ' en la hoja');
      meta = { timeZone: d.properties.timeZone || 'America/Mexico_City', mainTitle: main.properties.title };
      metaAt = Date.now();
      return meta;
    }

    function batchUrl(ranges, render) {
      return API + cfg.spreadsheetId + '/values:batchGet?majorDimension=ROWS&valueRenderOption=' + render +
        '&dateTimeRenderOption=SERIAL_NUMBER&' + ranges.map((r) => 'ranges=' + encodeURIComponent(r)).join('&');
    }

    return {
      isDemo: false,
      async connect() { await authorize(true); },
      async fetch() {
        const m = await getMeta(false);
        const mainRange = q(m.mainTitle) + '!A1:AZ';
        const cobRange = q(cfg.cobrosSheet) + '!A1:H';
        const [raw, fmt] = await Promise.all([
          api(batchUrl([mainRange, cobRange], 'UNFORMATTED_VALUE')),
          api(batchUrl([mainRange], 'FORMATTED_VALUE'))
        ]);
        return {
          main: raw.valueRanges[0].values || [],
          cobros: raw.valueRanges[1].values || [],
          mainFmt: fmt.valueRanges[0].values || [],
          meta: { timeZone: m.timeZone }
        };
      }
    };
  }

  root.STSSheets = { create };
})(typeof self !== 'undefined' ? self : this);
