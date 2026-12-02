/**
 * Sol Transportation Solutions LLC · Cobros
 * Pega este archivo en Extensiones > Apps Script de tu Google Sheet.
 *
 * Qué hace:
 *  - Crea la pestaña «Cobros» (ID, FechaHora, Agente, MontoUSD, AgentID, Nota).
 *  - Agrega una columna auxiliar oculta «AgentID» a la pestaña principal (ID estable por agente).
 *  - Pone las fórmulas de Today, Week1..Week4 y MonthlyCharged leyendo solo de «Cobros».
 *  - Asigna ID y fecha/hora a cada cobro nuevo, y mantiene al día el nombre si renombras a un agente.
 *
 * Semanas del mes: 1-7, 8-14, 15-21 y 22-fin de mes (cámbialas en WEEK_STARTS si ya usas otro criterio).
 */

// ---------- Ajustes ----------
var MAIN_SHEET_GID = 0;            // gid de tu pestaña principal (número después de gid= en la URL)
var COBROS_SHEET = 'Cobros';
var ID_HEADER = 'AgentID';
var COBROS_HEADERS = ['ID', 'FechaHora', 'Agente', 'MontoUSD', 'AgentID', 'Nota'];
var WEEK_STARTS = [1, 8, 15, 22];  // día del mes donde empieza cada semana (la 4.ª termina el último día)

// ---------- Menú ----------
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Cobros')
    .addItem('1) Configurar hoja', 'configurar')
    .addItem('2) Migrar acumulados existentes (una vez)', 'migrarAcumulados')
    .addItem('3) Activar actualización automática', 'instalarActivadores')
    .addSeparator()
    .addItem('Revisar y reparar ahora', 'reparar')
    .addToUi();
}

// ---------- Utilidades ----------
function mainSheet_() {
  var s = SpreadsheetApp.getActive().getSheets().filter(function (x) { return x.getSheetId() === MAIN_SHEET_GID; })[0];
  if (!s) throw new Error('No encuentro la pestaña con gid=' + MAIN_SHEET_GID + '. Ajusta MAIN_SHEET_GID.');
  return s;
}
function cobrosSheet_() {
  var ss = SpreadsheetApp.getActive();
  var s = ss.getSheetByName(COBROS_SHEET);
  if (!s) s = ss.insertSheet(COBROS_SHEET);
  return s;
}
function norm_(v) { return String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ''); }
function colMap_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var h = sheet.getRange(1, 1, 1, lastCol).getValues()[0], m = {};
  h.forEach(function (v, i) { var k = norm_(v); if (k && !(k in m)) m[k] = i + 1; });
  return m;
}
function letter_(n) {
  var s = ''; while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s;
}
function newId_(prefix, len) {
  return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, len).toUpperCase();
}
function nowStr_() {
  return Utilities.formatDate(new Date(), SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

// ---------- 1) Configurar ----------
function configurar() {
  var ss = SpreadsheetApp.getActive();
  var main = mainSheet_();
  ss.setRecalculationInterval(SpreadsheetApp.RecalculationInterval.MINUTE); // para que «Today» cambie a medianoche

  // Columna auxiliar oculta con el ID estable
  var m = colMap_(main);
  if (!(norm_(ID_HEADER) in m)) {
    var c = main.getLastColumn() + 1;
    main.getRange(1, c).setValue(ID_HEADER);
    main.hideColumns(c);
  }

  // Pestaña Cobros
  var cob = cobrosSheet_();
  cob.getRange(1, 1, 1, COBROS_HEADERS.length).setValues([COBROS_HEADERS])
    .setFontWeight('bold').setBackground('#ff7a00').setFontColor('#ffffff');
  cob.setFrozenRows(1);
  cob.hideColumns(5); // AgentID (auxiliar)
  cob.getRange('B2:B').setNumberFormat('yyyy-mm-dd hh:mm:ss');
  cob.getRange('D2:D').setNumberFormat('"$"#,##0.00');
  cob.setColumnWidth(1, 150); cob.setColumnWidth(2, 150); cob.setColumnWidth(3, 200); cob.setColumnWidth(4, 110); cob.setColumnWidth(6, 260);

  // Lista desplegable de agentes (siempre sigue los nombres actuales)
  var nameCol = colMap_(main)['name'];
  var rule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(main.getRange(2, nameCol, main.getMaxRows() - 1, 1), true)
    .setAllowInvalid(false).setHelpText('Elige un agente de la lista').build();
  cob.getRange('C2:C').setDataValidation(rule);

  // Resalta IDs de cobro repetidos
  var cf = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND($A2<>"",COUNTIF($A:$A,$A2)>1)')
    .setBackground('#f4c7c3').setRanges([cob.getRange('A2:F')]).build();
  cob.setConditionalFormatRules([cf]);

  reconcile_();
  SpreadsheetApp.getUi().alert(
    'Hoja configurada.\n\n• Si ya tenías montos acumulados en Week1..Week4, ejecuta ahora «2) Migrar acumulados existentes».\n' +
    '• Después ejecuta «3) Activar actualización automática» (pide permisos una sola vez).');
}

// ---------- Fórmulas (leen solo de «Cobros»; Today ya está dentro del mes y no se suma otra vez) ----------
function formulaFor_(kind, row, nameL, idL) {
  var MS = 'DATE(YEAR(TODAY()),MONTH(TODAY()),1)';
  var END = '(EOMONTH(TODAY(),0)+1)';
  var lo, hi;
  if (kind === 'today') { lo = 'TODAY()'; hi = '(TODAY()+1)'; }
  else if (kind === 'month') { lo = MS; hi = END; }
  else {
    var k = kind;                                   // 0..3
    lo = '(' + MS + '+' + (WEEK_STARTS[k] - 1) + ')';
    hi = k < 3 ? '(' + MS + '+' + (WEEK_STARTS[k + 1] - 1) + ')' : END;
  }
  return '=IF(OR($' + nameL + row + '="",$' + idL + row + '=""),"",SUMIFS(\'' + COBROS_SHEET + '\'!$D:$D,\'' + COBROS_SHEET +
    '\'!$E:$E,$' + idL + row + ',\'' + COBROS_SHEET + '\'!$B:$B,">="&' + lo + ',\'' + COBROS_SHEET + '\'!$B:$B,"<"&' + hi + '))';
}
function targetCols_(m) {
  return [
    ['today', m['today']], [0, m['week1']], [1, m['week2']], [2, m['week3']], [3, m['week4']], ['month', m['monthlycharged']]
  ].filter(function (x) { return x[1]; });
}

// ---------- Núcleo: asigna IDs, fórmulas y sincroniza nombres ----------
function reconcile_() {
  var ss = SpreadsheetApp.getActive();
  var main = mainSheet_();
  var cob = ss.getSheetByName(COBROS_SHEET);
  if (!cob) return;
  var m = colMap_(main);
  var nameC = m['name'], idC = m[norm_(ID_HEADER)];
  if (!nameC || !idC) return;

  // 1) Agentes: ID estable y único + fórmulas faltantes
  var lastRow = main.getLastRow();
  var idToName = {}, nameToId = {};
  if (lastRow >= 2) {
    var vals = main.getRange(2, 1, lastRow - 1, main.getLastColumn()).getValues();
    var seen = {};
    var nL = letter_(nameC), iL = letter_(idC);
    var targets = targetCols_(m);
    var forms = targets.map(function (t) { return main.getRange(2, t[1], lastRow - 1, 1).getFormulas(); });
    vals.forEach(function (r, i) {
      var name = String(r[nameC - 1]).trim();
      if (!name) return;
      var row = i + 2, id = String(r[idC - 1]).trim();
      if (!id || seen[id]) {                         // sin ID, o fila copiada con ID repetido
        id = newId_('AG-', 8);
        main.getRange(row, idC).setValue(id);
      }
      seen[id] = true;
      idToName[id] = name;
      if (!(name in nameToId)) nameToId[name] = id;
      targets.forEach(function (t, ti) {
        var cell = r[t[1] - 1], f = forms[ti][i][0];
        if ((cell === '' || cell === null) && !f) main.getRange(row, t[1]).setFormula(formulaFor_(t[0], row, nL, iL));
      });
    });
  }

  // 2) Cobros: AgentID, nombre vigente, ID de cobro y fecha/hora
  var cLast = cob.getLastRow();
  if (cLast < 2) return;
  var rng = cob.getRange(2, 1, cLast - 1, 6), data = rng.getValues();
  data.forEach(function (r, i) {
    var row = i + 2, id = String(r[0]).trim(), name = String(r[2]).trim(), amt = r[3], aid = String(r[4]).trim();
    if (!(aid in idToName)) aid = '';
    if (!aid && name && nameToId[name]) { aid = nameToId[name]; cob.getRange(row, 5).setValue(aid); }
    if (aid && idToName[aid] !== name) cob.getRange(row, 3).setValue(idToName[aid]);   // renombrado: conserva el vínculo
    var hasAmount = typeof amt === 'number' && amt !== 0;
    // Primero la fecha y al final el ID: el dashboard celebra cuando aparece el ID
    if (aid && hasAmount && (r[1] === '' || r[1] === null)) cob.getRange(row, 2).setValue(nowStr_());
    if (aid && hasAmount && !id) cob.getRange(row, 1).setValue(newId_('CB-', 10));
  });
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try { fn(); } finally { lock.releaseLock(); }
}
function reparar() { withLock_(reconcile_); }

// ---------- Activadores instalables ----------
function handleEdit(e) {
  try {
    var sh = e && e.range && e.range.getSheet();
    if (!sh) return;
    var name = sh.getName();
    if (name !== COBROS_SHEET && sh.getSheetId() !== MAIN_SHEET_GID) return;
    withLock_(function () {
      if (name === COBROS_SHEET && e.range.getColumn() <= 3 && e.range.getLastColumn() >= 3) {
        // Cambio explícito de agente en Cobros: vuelve a ligar el AgentID por el nombre elegido
        var main = mainSheet_(), m = colMap_(main), lr = main.getLastRow();
        var map = {};
        if (lr >= 2) main.getRange(2, 1, lr - 1, main.getLastColumn()).getValues().forEach(function (r) {
          var n = String(r[m['name'] - 1]).trim(); if (n && !(n in map)) map[n] = String(r[m[norm_(ID_HEADER)] - 1]).trim();
        });
        for (var r = e.range.getRow(); r <= e.range.getLastRow(); r++) {
          if (r < 2) continue;
          var n2 = String(sh.getRange(r, 3).getValue()).trim();
          if (n2 in map && map[n2]) sh.getRange(r, 5).setValue(map[n2]);
        }
      }
      reconcile_();
    });
  } catch (err) { console.error(err); }
}
function reconcileTimed() { withLock_(reconcile_); }

function instalarActivadores() {
  var ss = SpreadsheetApp.getActive();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var f = t.getHandlerFunction(); if (f === 'handleEdit' || f === 'reconcileTimed') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('handleEdit').forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger('reconcileTimed').timeBased().everyMinutes(1).create();
  reparar();
  SpreadsheetApp.getUi().alert('Listo. Los agentes y cobros nuevos reciben su ID automáticamente.');
}

// ---------- 2) Migrar acumulados existentes ----------
function migrarAcumulados() {
  var ui = SpreadsheetApp.getUi(), props = PropertiesService.getDocumentProperties();
  if (props.getProperty('migrado')) {
    if (ui.alert('Ya se migró el ' + props.getProperty('migrado') + '. Repetirlo duplicaría montos. ¿Continuar de todos modos?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  }
  if (ui.alert('Se hará una copia de respaldo de la pestaña principal. Los montos fijos de Week1..Week4 se registrarán en «Cobros» ' +
    '(Nota: #nocelebrar) y esas columnas pasarán a fórmulas. ¿Continuar?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;

  withLock_(function () {
    configurar_silencioso_();
    var ss = SpreadsheetApp.getActive(), main = mainSheet_(), cob = cobrosSheet_(), m = colMap_(main);
    main.copyTo(ss).setName('Respaldo ' + Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd HHmm'));
    var tz = ss.getSpreadsheetTimeZone(), now = new Date();
    var y = Number(Utilities.formatDate(now, tz, 'yyyy')), mo = Number(Utilities.formatDate(now, tz, 'MM'));
    var lr = main.getLastRow(), n = 0;
    if (lr >= 2) {
      var weekCols = [m['week1'], m['week2'], m['week3'], m['week4']];
      var vals = main.getRange(2, 1, lr - 1, main.getLastColumn()).getValues();
      var out = [];
      vals.forEach(function (r, i) {
        var name = String(r[m['name'] - 1]).trim(); if (!name) return;
        var id = String(r[m[norm_(ID_HEADER)] - 1]).trim();
        weekCols.forEach(function (c, k) {
          if (!c) return;
          var cell = main.getRange(i + 2, c);
          if (cell.getFormula()) return;                           // ya era fórmula: no se migra
          var v = r[c - 1];
          if (typeof v !== 'number' || v === 0) return;
          var d = Utilities.formatDate(new Date(y, mo - 1, WEEK_STARTS[k], 12, 0, 0), tz, 'yyyy-MM-dd HH:mm:ss');
          out.push([newId_('CB-', 10), d, name, v, id, '#nocelebrar Migrado de Week' + (k + 1)]);
        });
      });
      if (out.length) {
        var start = Math.max(cob.getLastRow(), 1) + 1;
        cob.getRange(start, 1, out.length, 6).setValues(out);
        n = out.length;
      }
      // Reemplaza columnas calculadas por fórmulas (el respaldo conserva lo anterior)
      var nL = letter_(m['name']), iL = letter_(m[norm_(ID_HEADER)]);
      targetCols_(m).forEach(function (t) {
        for (var i = 0; i < vals.length; i++) {
          if (!String(vals[i][m['name'] - 1]).trim()) continue;
          main.getRange(i + 2, t[1]).setFormula(formulaFor_(t[0], i + 2, nL, iL));
        }
      });
    }
    props.setProperty('migrado', Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm'));
    ui.alert('Migración lista: ' + n + ' registro(s) creados en «Cobros». Revisa que el total mensual coincida con tu respaldo.');
  });
}
function configurar_silencioso_() {
  var main = mainSheet_(), m = colMap_(main);
  if (!(norm_(ID_HEADER) in m)) { var c = main.getLastColumn() + 1; main.getRange(1, c).setValue(ID_HEADER); main.hideColumns(c); }
  var cob = cobrosSheet_();
  if (!cob.getRange(1, 1).getValue()) {
    cob.getRange(1, 1, 1, COBROS_HEADERS.length).setValues([COBROS_HEADERS]);
  }
  reconcile_();
}
