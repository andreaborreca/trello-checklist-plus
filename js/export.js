/**
 * Checklist+ - export popover. Reads the Checklist+ data of every card on the
 * board and offers it as a CSV download (with a copy-to-clipboard fallback),
 * as an Excel workbook or a CSV, for all months/clients or only the selected ones.
 * Read-only: nothing is written to Trello and nothing leaves the browser.
 */
/* global TrelloPowerUp */
(function () {
  'use strict';

  var store = window.CP.store;
  var calc = window.CP.calc;
  var exportcsv = window.CP.exportcsv;

  // Only cards in the development team's columns count in the export.
  var COLUMN_PREFIX = 'TEAM SVILUPPO - ';
  function isTeamColumn(name) {
    return String(name || '').replace(/\s+/g, ' ').trim().toUpperCase().indexOf(COLUMN_PREFIX) === 0;
  }

  var MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

  var statusEl = document.getElementById('cp-export-status');
  var errorEl = document.getElementById('cp-popup-error');
  var downloadEl = document.getElementById('cp-export-download');
  var excelEl = document.getElementById('cp-export-excel');
  var monthsEl = document.getElementById('cp-export-months');
  var selectEl = document.getElementById('cp-month-select');
  var clientsEl = document.getElementById('cp-export-clients');
  var clientSelectEl = document.getElementById('cp-client-select');

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
  }
  applyTheme(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  function fail(prefix, err) {
    errorEl.textContent = prefix + (err && err.message ? ': ' + err.message : '');
    errorEl.hidden = false;
    statusEl.hidden = true;
    if (window.console) console.error('[Checklist+]', err);
  }

  var t;
  try { t = TrelloPowerUp.iframe(); } catch (err) { fail('Errore di inizializzazione', err); return; }

  var data = [];        // [{name, state}] for every card
  var names = {};       // member id -> name
  var memberAreas = {}; // member id -> area name
  var boardName = '';
  var columnCount = 0;  // columns "TEAM SVILUPPO - *" found on the board
  var blobUrl = '';

  function resize() { t.sizeTo('#cp-export').catch(function () {}); }

  function monthLabel(key) {
    return key === exportcsv.NO_MONTH ? 'Senza data' : MONTHS[+key.slice(5, 7) - 1] + ' ' + key.slice(0, 4);
  }

  /*
   * Periods: a month ("m:2026-11"), a quarter ("q:2026-4", trimestre), a
   * four-month period ("t:2026-3", quadrimestre) or a year ("y:2026").
   * Each one is the set of its months; "Senza data" is "m:none".
   */
  var QUARTERS = ['gen-mar', 'apr-giu', 'lug-set', 'ott-dic'];
  var THIRDS = ['gen-apr', 'mag-ago', 'set-dic'];

  function monthsOf(value) {
    var kind = value.slice(0, 1);
    var rest = value.slice(2);
    if (kind === 'm') return [rest];
    var year = rest.slice(0, 4);
    var n = +rest.slice(5) || 0;
    var size = kind === 'q' ? 3 : kind === 't' ? 4 : 12;
    var first = kind === 'y' ? 1 : (n - 1) * size + 1;
    var out = [];
    for (var m = first; m < first + size; m++) out.push(year + '-' + String(m).padStart(2, '0'));
    return out;
  }

  function periodLabel(value) {
    var kind = value.slice(0, 1);
    var rest = value.slice(2);
    if (kind === 'm') return monthLabel(rest);
    var year = rest.slice(0, 4);
    var n = +rest.slice(5);
    if (kind === 'q') return n + '° trimestre ' + year + ' (' + QUARTERS[n - 1] + ')';
    if (kind === 't') return n + '° quadrimestre ' + year + ' (' + THIRDS[n - 1] + ')';
    return 'Anno ' + year;
  }

  /** File name part: 2026-11, 2026-T4 (trimestre), 2026-Q3 (quadrimestre), 2026. */
  function periodSlug(value) {
    var kind = value.slice(0, 1);
    var rest = value.slice(2);
    if (kind === 'q') return rest.slice(0, 4) + '-T' + rest.slice(5);
    if (kind === 't') return rest.slice(0, 4) + '-Q' + rest.slice(5);
    return rest;
  }

  /** Months of the selected period as a Set, or null for "Tutti i periodi". */
  function selection() {
    return selectEl.value ? new Set(monthsOf(selectEl.value)) : null;
  }

  /** File name like "checklist-plus_board_2026-11.csv" (date of export when all months). */
  function fileName(sel, ext) {
    var slug = String(boardName || 'board').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'board';
    var suffix = selectEl.value ? periodSlug(selectEl.value) : window.CP.workdays.todayIso();
    if (clientSelectEl.value) suffix = clientSelectEl.value.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '_' + suffix;
    return 'checklist-plus_' + slug + '_' + suffix + '.' + ext;
  }

  /** Rebuilds the CSV for the current month selection and refreshes the buttons. */
  function refresh() {
    var sel = selection();
    var out = exportcsv.build(data, names, new Set(), sel, memberAreas, clientSelectEl.value);
    var has = out.stats.tasks > 0;
    statusEl.textContent = !columnCount
      ? 'Nessuna colonna "' + COLUMN_PREFIX + '..." sulla bacheca: l\'export conta solo le card in quelle colonne.'
      : has
      ? 'Colonne "' + COLUMN_PREFIX + '..." (' + columnCount + '): ' + out.stats.cards + ' card, ' + out.stats.lists + ' checklist, ' + out.stats.tasks + ' task, ' + calc.fmtNumber(out.stats.effort) + ' giorni lavorati.'
      : (sel || clientSelectEl.value ? 'Nessun task con i filtri selezionati.' : 'Nessuna Checklist+ con elementi nelle colonne "' + COLUMN_PREFIX + '...".');

    // CSV link (secondary format).
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = URL.createObjectURL(new Blob([out.csv], { type: 'text/csv;charset=utf-8' }));
    downloadEl.href = blobUrl;
    downloadEl.download = fileName(sel, 'csv');
    downloadEl.hidden = !has;
    excelEl.hidden = !has;
    resize();
  }

  /** Builds the Excel workbook for the current filters and downloads it. */
  function downloadExcel() {
    // The Excel library is a separate file: say so clearly if it did not load.
    if (!window.ExcelJS) {
      fail('Libreria Excel non caricata (manca vendor/exceljs.min.js sul sito). Usa il CSV oppure carica il file', null);
      statusEl.hidden = false;
      resize();
      return;
    }
    var sel = selection();
    var tree = exportcsv.collect(data, names, new Set(), sel, memberAreas, clientSelectEl.value);
    var today = window.CP.workdays.todayIso();
    excelEl.disabled = true;
    errorEl.hidden = true;
    // Promise.resolve().then: a synchronous failure is reported like any other.
    Promise.resolve().then(function () { return window.CP.exportxlsx.toBuffer(tree, {
      board: boardName,
      exportedOn: today.slice(8, 10) + '/' + today.slice(5, 7) + '/' + today.slice(0, 4),
      monthLabel: selectEl.value ? periodLabel(selectEl.value) : 'tutti',
      clientLabel: clientSelectEl.value || 'tutti'
    }); }).then(function (buffer) {
      var url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      var a = document.createElement('a');
      a.href = url;
      a.download = fileName(sel, 'xlsx');
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    }).catch(function (err) { fail('Creazione del file Excel non riuscita', err); resize(); })
      .then(function () { excelEl.disabled = false; });
  }

  /**
   * Fills the period select with the periods that have tasks, most recent
   * first: months, quarters (trimestri), four-month periods (quadrimestri)
   * and years; "Senza data" last.
   */
  function renderMonths() {
    var months = exportcsv.listMonths(data);
    if (!months.length) return;
    monthsEl.hidden = false;
    var counts = { m: {}, q: {}, t: {}, y: {} };
    months.forEach(function (m) {
      if (m.key === exportcsv.NO_MONTH) return;
      var year = m.key.slice(0, 4);
      var month = +m.key.slice(5, 7);
      var keys = { m: m.key, q: year + '-' + Math.ceil(month / 3), t: year + '-' + Math.ceil(month / 4), y: year };
      Object.keys(keys).forEach(function (k) { counts[k][keys[k]] = (counts[k][keys[k]] || 0) + m.count; });
    });
    [['m', 'Mesi'], ['q', 'Trimestri'], ['t', 'Quadrimestri'], ['y', 'Anni']].forEach(function (g) {
      var keys = Object.keys(counts[g[0]]).sort().reverse();
      if (!keys.length) return;
      var group = document.createElement('optgroup');
      group.label = g[1];
      keys.forEach(function (k) {
        var opt = document.createElement('option');
        opt.value = g[0] + ':' + k;
        opt.textContent = periodLabel(opt.value) + ' (' + counts[g[0]][k] + ' task)';
        group.appendChild(opt);
      });
      selectEl.appendChild(group);
    });
    var undated = months.filter(function (m) { return m.key === exportcsv.NO_MONTH; })[0];
    if (undated) {
      var opt = document.createElement('option');
      opt.value = 'm:' + exportcsv.NO_MONTH;
      opt.textContent = 'Senza data (' + undated.count + ' task)';
      selectEl.appendChild(opt);
    }
  }

  /** Fills the client select with the clients found in the data. */
  function renderClients() {
    var clients = exportcsv.listClients(data);
    if (!clients.length) return;
    clientsEl.hidden = false;
    clients.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c.key;
      opt.textContent = c.key + ' (' + c.count + ' checklist)';
      clientSelectEl.appendChild(opt);
    });
  }

  selectEl.addEventListener('change', refresh);
  clientSelectEl.addEventListener('change', refresh);

  excelEl.addEventListener('click', downloadExcel);

  t.render(function () {
    applyTheme(window.CP.pop.detectTheme(t));

    return Promise.all([
      t.cards('id', 'name', 'idList'),
      t.board('name', 'members'),
      window.CP.people.loadAreas(t),
      window.CP.people.loadClients(t),
      t.lists('id', 'name')
    ]).then(function (res) {
      calc.setClients(res[3] || []);
      var areaKeys = res[2] || {};
      Object.keys(areaKeys).forEach(function (id) { memberAreas[id] = window.CP.people.areaName(areaKeys[id]); });
      var teamColumns = {};
      (res[4] || []).forEach(function (l) { if (isTeamColumn(l.name)) teamColumns[l.id] = true; });
      columnCount = Object.keys(teamColumns).length;
      var cards = (res[0] || []).filter(function (c) { return teamColumns[c.idList]; });
      var board = res[1] || {};
      boardName = board.name || '';
      (board.members || []).forEach(function (m) { names[m.id] = m.fullName || m.username || ''; });

      // Read each card's shared Checklist+ data; a failing card is skipped, not fatal.
      return Promise.all(cards.map(function (c) {
        return t.get(c.id, 'shared', store.KEY)
          .then(function (blob) { return { name: c.name, state: store.decode(blob) }; })
          .catch(function () { return { name: c.name, state: store.emptyState() }; });
      })).then(function (withData) {
        data = withData;
        renderMonths();
        renderClients();
        refresh();
      });
    }).catch(function (err) { fail('Impossibile leggere le card della bacheca', err); resize(); });
  });
})();
